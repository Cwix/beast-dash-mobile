import { createApi } from './api';
import { createCache } from './cache';
import { EVENTS_SILENCE, checkVersion, follow, type FollowStatus, type Verdict } from './client';
import type { Connection, DashState, Ports, Session } from './contract';
import { applyOps } from './patch';
import type { SseEvent } from './sse';

export const SAVE_EVERY = 30_000;

const NO_SESSIONS: Session[] = [];

export function createConnection(ports: Ports): Connection {
  const cache = createCache(ports.kv);
  const listeners = new Set<() => void>();
  let status: FollowStatus = 'connecting';
  let url: string | null = null;
  let state: DashState | null = null;
  let seq: number | null = null;
  let seenAt: number | null = null;
  let storedAt: number | null = null;
  let unsubscribe = () => {};

  const notify = () => {
    for (const fn of [...listeners]) fn();
  };
  const save = () => {
    if (url === null || state === null || seenAt === null || seenAt === storedAt) return;
    cache.saveState(url, state, seenAt);
    storedAt = seenAt;
  };
  const adopt = (next: string | null) => {
    if (next === url) return;
    const saved = next === null ? null : cache.state(next);
    url = next;
    state = saved?.value ?? null;
    seenAt = saved?.at ?? null;
    storedAt = seenAt;
    notify();
  };
  const take = (next: DashState, nextSeq: number): Verdict => {
    if (!Array.isArray(next.runtime?.sessions)) return 'reconnect';
    state = { ...next, seq: nextSeq };
    seq = nextSeq;
    seenAt = ports.now();
    if (storedAt === null || Math.abs(seenAt - storedAt) >= SAVE_EVERY) save();
    if (status === 'live') notify();
    return 'live';
  };
  const onEvent = ({ name, data }: SseEvent): Verdict => {
    if (name === 'ping' && seq !== null) seenAt = ports.now();
    if (name !== 'state' && name !== 'patch') return 'ok';
    const body = JSON.parse(data);
    if (name === 'state') return typeof body?.seq === 'number' ? take(body, body.seq) : 'reconnect';
    if (!state || seq === null || body?.from !== seq || typeof body.to !== 'number') return 'reconnect';
    return take(applyOps(state, body.ops), body.to);
  };

  const follower = follow(ports, {
    silence: EVENTS_SILENCE,
    async open(signal) {
      const server = await ports.secrets.read();
      if (signal.aborted) throw new Error('Aborted');
      seq = null;
      adopt(server?.url ?? null);
      if (!server) return 'unpaired';
      const api = createApi(ports, server);
      return (await checkVersion(api)) ?? api.events(signal);
    },
    onEvent,
    onStatus(next) {
      if (status === 'live') save();
      status = next;
      notify();
    },
  });

  return {
    link: () => (status === 'connecting' && state ? 'stale' : status),
    sessions: () => state?.runtime.sessions ?? NO_SESSIONS,
    state: () => state,
    savedAt: () => (status === 'live' ? null : seenAt),
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    start() {
      unsubscribe();
      unsubscribe = ports.phase.onChange(phase => {
        if (phase === 'background') save();
      });
      follower.start();
    },
    stop() {
      unsubscribe();
      follower.stop();
    },
    retry: () => follower.retry(),
  };
}
