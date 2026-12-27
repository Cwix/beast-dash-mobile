import type { AppPhase, KeyValue, PushPayload } from './contract';

export type PushState = 'on' | 'off' | 'denied' | 'unavailable' | 'failed';

export interface PushStatus {
  state: PushState;
  message: string;
}

export interface PushAsk {
  rid: string;
  question: string;
  options: string[];
}

export interface ParsedPush extends PushPayload {
  plan?: string;
  ask?: PushAsk;
}

export interface NativePush {
  register(ask: boolean): Promise<PushStatus>;
  unregister(): Promise<PushStatus>;
  takeOpened(): string | undefined;
  onOpened(fn: () => void): () => void;
  setActiveChat(session: string | undefined): void;
  clear(session: string): void;
}

export interface PushOptions {
  native: NativePush;
  kv: KeyValue;
  phase: AppPhase;
  now(): number;
  open(session: string | null): void;
}

export interface PushController {
  start(): () => void;
  setReady(ready: boolean, supported?: boolean): void;
  showChat(session: string | null): void;
  enable(): Promise<PushStatus>;
  disable(): Promise<PushStatus>;
  forget(): Promise<PushStatus>;
  restore(): void;
  status(): PushStatus;
  subscribe(fn: () => void): () => void;
}

export const REGISTER_MS = 6 * 3600e3;
export const RETRY_MS = 60e3;

const WANTED = 'push.wanted';
const ASKED = 'push.asked';
const SESSION = /^[\w.-]{1,64}$/;

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

function parseAsk(value: unknown): PushAsk | undefined {
  const ask = record(value);
  const rid = text(ask?.rid);
  const question = text(ask?.question);
  if (!ask || !rid || !question) return undefined;
  const options = Array.isArray(ask.options) ? ask.options.filter(option => typeof option === 'string') : [];
  return { rid, question, options };
}

export function parsePush(json: string): ParsedPush | null {
  let data: Record<string, unknown> | undefined;
  try {
    data = record(JSON.parse(json));
  } catch {
    return null;
  }
  if (!data) return null;
  return {
    title: text(data.title) ?? '',
    body: text(data.body) ?? '',
    url: text(data.url) ?? '/',
    tag: text(data.tag),
    session: text(data.session),
    since: Number.isSafeInteger(data.since) ? (data.since as number) : undefined,
    kind: text(data.kind),
    plan: text(data.plan),
    ask: parseAsk(data.ask),
  };
}

export function chatOf(push: ParsedPush | null): string | null {
  if (!push) return null;
  const query = push.url.startsWith('/?') ? new URLSearchParams(push.url.slice(2)) : undefined;
  const session = push.session ?? query?.get('term') ?? '';
  return SESSION.test(session) ? session : null;
}

export function createPush({ native, kv, phase, now, open }: PushOptions): PushController {
  const listeners = new Set<() => void>();
  let current: PushStatus = { state: 'off', message: '' };
  let nextAt = 0;
  let running: Promise<PushStatus> | null = null;
  let stopping: Promise<PushStatus> | null = null;
  let offAsked = 0;
  let offDone = 0;
  let ready = false;
  let supported = false;
  let shown: string | null = null;
  let forgotten: string | null = null;

  const setStatus = (next: PushStatus) => {
    current = next;
    for (const fn of listeners) fn();
    return next;
  };

  const run = (before: Promise<PushStatus> | null, work: () => Promise<PushStatus>): Promise<PushStatus> => {
    const next: Promise<PushStatus> = (async () => {
      await before;
      try {
        return setStatus(await work());
      } catch {
        return setStatus({ state: 'failed', message: 'Notifications could not be changed. Try again.' });
      }
    })();
    running = next;
    void next.then(() => {
      if (running === next) running = null;
    });
    return next;
  };

  const register = (ask: boolean): Promise<PushStatus> => {
    const asked = offAsked;
    return run(running, async () => {
      if (offDone > asked) return current;
      nextAt = now() + RETRY_MS;
      let status: PushStatus;
      try {
        if (ask) kv.set(ASKED, '1');
        status = await native.register(ask);
      } catch (error) {
        if (offDone > asked) return current;
        throw error;
      }
      if (offDone > asked) {
        if (kv.get(WANTED) !== '1') void unregister();
        return current;
      }
      nextAt = now() + (status.state === 'failed' || status.state === 'denied' ? RETRY_MS : REGISTER_MS);
      return status;
    });
  };

  const unregister = (): Promise<PushStatus> => {
    const asked = ++offAsked;
    stopping = run(stopping, async () => {
      nextAt = 0;
      try {
        return await native.unregister();
      } finally {
        offDone = asked;
      }
    });
    return stopping;
  };

  const refresh = () => {
    if (!ready || !supported || running || phase.current() !== 'active' || kv.get(WANTED) !== '1') return;
    if (now() >= nextAt || nextAt - now() > REGISTER_MS) void register(kv.get(ASKED) !== '1');
  };

  const openPending = () => {
    if (!ready) return;
    const json = native.takeOpened();
    if (json !== undefined) open(chatOf(parsePush(json)));
  };

  const markShown = () => {
    const active = phase.current() === 'active' ? shown : null;
    native.setActiveChat(active ?? undefined);
    if (active) native.clear(active);
  };

  return {
    start() {
      const stopOpened = native.onOpened(openPending);
      const stopPhase = phase.onChange(() => {
        markShown();
        refresh();
      });
      openPending();
      return () => {
        stopOpened();
        stopPhase();
        native.setActiveChat(undefined);
      };
    },
    setReady(next, fits = true) {
      ready = next;
      supported = fits;
      if (!ready) {
        nextAt = 0;
        return;
      }
      openPending();
      refresh();
    },
    showChat(session) {
      shown = session;
      markShown();
      if (!session) return;
      if (kv.get(WANTED) === null) kv.set(WANTED, '1');
      refresh();
    },
    enable() {
      kv.set(WANTED, '1');
      return register(true);
    },
    disable() {
      kv.set(WANTED, '0');
      return unregister();
    },
    forget() {
      forgotten = kv.get(WANTED);
      kv.remove(WANTED);
      return unregister();
    },
    restore() {
      if (forgotten === null) return;
      kv.set(WANTED, forgotten);
      if (forgotten === '1') void register(false);
      forgotten = null;
    },
    status: () => current,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
