import type { AppPhase, HttpRequest, HttpResponse, KeyValue, Phase, Ports, SecretStore, Server } from '../../src/core/contract';

export const SEED = Number(process.env.SEED ?? 20261226);
export const TOKEN = 'tok-SECRET-7f3a9c';
export const SERVER: Server = { url: 'https://dash.example', token: TOKEN, deviceId: 'dev-1', name: 'Dash' };

export interface Rng {
  next(): number;
  int(max: number): number;
  pick<T>(items: readonly T[]): T;
  chance(p: number): boolean;
}

export const rng = (seed: number): Rng => {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (max: number) => Math.floor(next() * max);
  return { next, int, pick: (items) => items[int(items.length)]!, chance: (p) => next() < p };
};

export const seeds = (count: number): number[] =>
  process.env.SEED ? [SEED] : Array.from({ length: count }, (_, i) => SEED + i * 7919);

export const cut = (bytes: Uint8Array, r: Rng, longest = 40): Uint8Array[] => {
  const parts: Uint8Array[] = [];
  let at = 0;
  while (at < bytes.length) {
    const size = r.chance(0.1) ? 0 : 1 + r.int(longest);
    parts.push(bytes.slice(at, at + size));
    at += size;
  }
  return parts;
};

export const settle = async (rounds = 30) => {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
  await new Promise<void>((done) => setImmediate(done));
  for (let i = 0; i < rounds; i++) await Promise.resolve();
};

interface Timer {
  due: number;
  fn: () => void;
}

export class Clock {
  time = 1_800_000_000_000;
  private timers = new Map<number, Timer>();
  private count = 0;

  now = () => this.time;

  after = (ms: number, fn: () => void) => {
    const id = ++this.count;
    this.timers.set(id, { due: this.time + Math.max(0, ms), fn });
    return () => {
      this.timers.delete(id);
    };
  };

  pending() {
    return this.timers.size;
  }

  async advance(ms: number) {
    await settle();
    const end = this.time + ms;
    for (;;) {
      const next = [...this.timers].filter(([, t]) => t.due <= end).sort(([ai, a], [bi, b]) => a.due - b.due || ai - bi)[0];
      if (!next) break;
      const [id, timer] = next;
      this.timers.delete(id);
      this.time = Math.max(this.time, timer.due);
      timer.fn();
      await settle(10);
    }
    this.time = end;
    await settle();
  }

  jump(ms: number) {
    this.time += ms;
  }
}

export class Stream {
  private queue: Uint8Array[] = [];
  private wake: (() => void) | null = null;
  private ended = false;
  private failure: Error | null = null;
  closed = false;

  push(data: Uint8Array | string) {
    this.queue.push(typeof data === 'string' ? new TextEncoder().encode(data) : data);
    this.wake?.();
  }

  event(name: string, data: unknown) {
    this.push(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  end() {
    this.ended = true;
    this.wake?.();
  }

  fail(message = 'connection reset') {
    this.failure = new Error(message);
    this.wake?.();
  }

  async *read(signal?: AbortSignal): AsyncGenerator<Uint8Array> {
    const onAbort = () => this.fail('aborted');
    signal?.addEventListener('abort', onAbort);
    try {
      for (;;) {
        if (this.failure) throw this.failure;
        const next = this.queue.shift();
        if (next) {
          yield next;
          continue;
        }
        if (this.ended) return;
        await new Promise<void>((wake) => {
          this.wake = wake;
        });
        this.wake = null;
      }
    } finally {
      this.closed = true;
      signal?.removeEventListener('abort', onAbort);
    }
  }
}

export type Reply = { status?: number; json?: unknown; text?: string; stream?: Stream; headers?: Record<string, string> };
export type Handler = (req: HttpRequest, path: string, query: URLSearchParams) => Reply | Promise<Reply>;

export interface Call {
  method: string;
  path: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal | undefined;
  at: number;
}

const parse = (body: HttpRequest['body']): unknown => {
  if (typeof body !== 'string') return body ?? null;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
};

async function* once(text: string) {
  yield new TextEncoder().encode(text);
}

export class Net {
  calls: Call[] = [];
  handler: Handler;
  private clock: Clock;
  private skew: number;

  constructor(clock: Clock, handler: Handler, skew = 0) {
    this.clock = clock;
    this.handler = handler;
    this.skew = skew;
  }

  posts(path?: string) {
    return this.calls.filter((c) => c.method === 'POST' && (!path || c.path === path));
  }

  http = async (req: HttpRequest): Promise<HttpResponse> => {
    const url = new URL(req.url);
    this.calls.push({
      method: req.method,
      path: url.pathname,
      url: req.url,
      headers: { ...req.headers },
      body: parse(req.body),
      signal: req.signal,
      at: this.clock.now(),
    });
    if (req.signal?.aborted) throw new Error('aborted');
    const answer = Promise.resolve(this.handler(req, url.pathname, url.searchParams));
    const aborted = new Promise<never>((_, reject) => {
      req.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
    aborted.catch(() => {});
    const reply = await Promise.race([answer, aborted]);
    const text = reply.text ?? (reply.json === undefined ? '' : JSON.stringify(reply.json));
    return {
      status: reply.status ?? 200,
      headers: { date: new Date(this.clock.now() + this.skew).toUTCString(), ...reply.headers },
      text: async () => text,
      stream: () => (reply.stream ? reply.stream.read(req.signal) : once(text)),
    };
  };
}

export class Kv implements KeyValue {
  data = new Map<string, string>();
  writes = 0;
  beforeWrite: ((n: number, key: string) => void) | null = null;

  get(key: string) {
    return this.data.get(key) ?? null;
  }

  set(key: string, value: string) {
    this.beforeWrite?.(++this.writes, key);
    this.data.set(key, value);
  }

  remove(key: string) {
    this.beforeWrite?.(++this.writes, key);
    this.data.delete(key);
  }

  copy() {
    const kv = new Kv();
    kv.data = new Map(this.data);
    return kv;
  }

  dump() {
    return JSON.stringify([...this.data]);
  }
}

export class Secrets implements SecretStore {
  value: Server | null;

  constructor(value: Server | null = SERVER) {
    this.value = value;
  }

  read = async () => this.value;

  write = async (server: Server | null) => {
    this.value = server;
  };
}

export class PhaseSwitch implements AppPhase {
  private phase: Phase = 'active';
  private fns = new Set<(phase: Phase) => void>();

  current = () => this.phase;

  onChange = (fn: (phase: Phase) => void) => {
    this.fns.add(fn);
    return () => {
      this.fns.delete(fn);
    };
  };

  set(phase: Phase) {
    this.phase = phase;
    for (const fn of [...this.fns]) fn(phase);
  }
}

export interface World {
  ports: Ports;
  clock: Clock;
  net: Net;
  kv: Kv;
  secrets: Secrets;
  phase: PhaseSwitch;
}

let ids = 0;

export const world = (handler: Handler, options: { kv?: Kv; secrets?: Secrets; clock?: Clock; skew?: number } = {}): World => {
  const clock = options.clock ?? new Clock();
  const net = new Net(clock, handler, options.skew);
  const kv = options.kv ?? new Kv();
  const secrets = options.secrets ?? new Secrets();
  const phase = new PhaseSwitch();
  const ports: Ports = {
    http: net.http,
    now: clock.now,
    after: clock.after,
    newId: () => `id-${++ids}`,
    kv,
    secrets,
    phase,
  };
  return { ports, clock, net, kv, secrets, phase };
};

const words = (arg: unknown) => {
  if (arg instanceof Error) return `${arg.message} ${arg.stack} ${JSON.stringify(arg)}`;
  return typeof arg === 'string' ? arg : String(JSON.stringify(arg));
};

export const watchLogs = () => {
  const lines: string[] = [];
  const names = ['log', 'info', 'warn', 'error', 'debug'] as const;
  const saved = names.map((name) => console[name]);
  names.forEach((name) => {
    console[name] = (...args: unknown[]) => {
      lines.push(args.map(words).join(' '));
    };
  });
  return {
    lines,
    restore: () =>
      names.forEach((name, i) => {
        console[name] = saved[i]!;
      }),
  };
};
