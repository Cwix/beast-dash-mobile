import { liveEventOf, NOT_LIVE, reduceLive, type Live } from '../../src/core/live';
import { SseParser } from '../../src/core/sse';
import type { HttpRequest, HttpResponse, Phase, Ports, Server } from '../../src/core/contract';

export interface TestPorts extends Ports {
  requests: { method: string; path: string; headers: Record<string, string> }[];
  loseReplyOf(path: string): void;
  setPhase(phase: Phase): void;
}

const paired = new Map<string, Server>();

export function testPorts(clockAhead = 0): TestPorts {
  const store = new Map<string, string>();
  const listeners = new Set<(phase: Phase) => void>();
  const requests: TestPorts['requests'] = [];
  const lost: string[] = [];
  const key = crypto.randomUUID();
  let phase: Phase = 'active';

  return {
    requests,
    loseReplyOf: path => void lost.push(path),
    setPhase(next) {
      phase = next;
      for (const fn of [...listeners]) fn(next);
    },
    async http(request: HttpRequest): Promise<HttpResponse> {
      const path = new URL(request.url).pathname;
      requests.push({ method: request.method, path, headers: request.headers ?? {} });
      const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, signal: request.signal });
      const at = lost.indexOf(path);
      if (at !== -1) {
        lost.splice(at, 1);
        await response.text();
        throw new Error('The connection was lost');
      }
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        text: () => response.text(),
        stream: () => response.body as unknown as AsyncIterable<Uint8Array>,
      };
    },
    now: () => Date.now() + clockAhead,
    after(ms, fn) {
      const timer = setTimeout(fn, ms);
      return () => clearTimeout(timer);
    },
    newId: () => crypto.randomUUID(),
    kv: {
      get: name => store.get(name) ?? null,
      set: (name, value) => void store.set(name, value),
      remove: name => void store.delete(name),
    },
    secrets: {
      read: async () => paired.get(key) ?? null,
      write: async server => void (server ? paired.set(key, server) : paired.delete(key)),
    },
    phase: {
      current: () => phase,
      onChange(fn) {
        listeners.add(fn);
        return () => void listeners.delete(fn);
      },
    },
  };
}

export async function until<T>(what: string, check: () => T | Promise<T>, ms = 8_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value as NonNullable<T>;
    if (Date.now() > end) throw new Error(`Waited ${ms} ms for: ${what}`);
    await Bun.sleep(20);
  }
}

export interface Tail {
  events: { name: string; body: any }[];
  live(): Live;
  ended(): boolean;
  close(): void;
}

export async function tail(open: (signal: AbortSignal) => Promise<HttpResponse>): Promise<Tail> {
  const abort = new AbortController();
  const response = await open(abort.signal);
  if (response.status !== 200) throw new Error(`The live stream answered ${response.status}`);
  const events: Tail['events'] = [];
  const parser = new SseParser();
  let live = NOT_LIVE;
  let ended = false;
  const read = async () => {
    try {
      for await (const chunk of response.stream()) {
        for (const { name, data } of parser.push(chunk)) {
          events.push({ name, body: JSON.parse(data) });
          const event = liveEventOf(name, data);
          if (event) live = reduceLive(live, event, Date.now());
        }
      }
    } catch {
      ended = true;
    }
    ended = true;
  };
  void read();
  return { events, live: () => live, ended: () => ended, close: () => abort.abort() };
}
