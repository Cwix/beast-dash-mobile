import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApi, type Api, type Reply } from '../src/core/api';
import type { HttpRequest, HttpResponse, Ports } from '../src/core/contract';
import { DEMO_SERVER, createDemo } from '../src/core/demo';
import { createWrite, type Write } from '../src/core/outbox';
import { SseParser } from '../src/core/sse';

interface Route {
  query?: string[];
  body?: string[] | 'bytes';
  reply?: string;
  events?: Record<string, string>;
  errors?: Record<string, string>;
}
interface List {
  commit: string;
  routes: Record<string, Route>;
  errors: Record<string, string>;
  shapes: Record<string, string | Record<string, string>>;
}
type Http = Ports['http'];

const list: List = JSON.parse(readFileSync(join(import.meta.dir, '../fixtures/app-contract.json'), 'utf8'));
const { routes, shapes } = list;
const TOKEN = 'fixture-token-'.padEnd(43, '0');
const LEFT_OUT = / is missing, .*\|null$|\.(settings\.accounts|settings\.folderAccounts|secrets|problems) is missing/;

const choices = (type: string): string[] =>
  type.split('|').flatMap(one => {
    const shape = shapes[one];
    return typeof shape === 'string' ? choices(shape) : [one];
  });

function fits(type: string, value: any): boolean {
  if (type === 'any') return true;
  if (type === 'null') return value === null;
  if (type === 'true') return value === true;
  if (type.startsWith("'")) return value === type.slice(1, -1);
  if (type.endsWith('[]')) return Array.isArray(value);
  const shape = shapes[type];
  if (!shape && !type.endsWith('{}')) return typeof value === type;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.entries(shape ?? {}).every(([field, t]) => field.endsWith('?') || !/^('[^|]*'|true)$/.test(t) || fits(t, value[field]));
}

function check(type: string, value: any, at: string): string[] {
  const one = choices(type).find(t => fits(t, value));
  if (!one) return [`${at} is ${JSON.stringify(value)?.slice(0, 80)}, the app reads ${type}`];
  if (one.endsWith('[]')) return value.flatMap((v: unknown, i: number) => check(one.slice(0, -2), v, `${at}[${i}]`));
  if (one.endsWith('{}')) return Object.entries(value).flatMap(([key, v]) => check(one.slice(0, -2), v, `${at}.${key}`));
  return Object.entries(shapes[one] ?? {}).flatMap(([field, t]) => {
    const name = field.replace(/\?$/, '');
    if (!Object.hasOwn(value, name)) return field === name ? [`${at}.${name} is missing, the app reads ${t}`] : [];
    return check(t, value[name], `${at}.${name}`);
  });
}

function routeOf({ method, url }: HttpRequest): string {
  const { pathname, searchParams } = new URL(url);
  const found = Object.keys(routes).filter(route => {
    const [verb, address] = route.split(' ') as [string, string];
    const [path, fixed] = address.split('?') as [string, string?];
    const [name, value] = fixed?.split('=') ?? [];
    return verb === method && new RegExp(`^/api/${path.replace(/:\w+$/, '.+').replace(/:\w+/g, '[^/]+')}$`).test(pathname) && (!name || searchParams.get(name) === value);
  });
  return found.sort((a, b) => b.length - a.length)[0] ?? `${method} ${pathname}`;
}

function guard(http: Http) {
  const wrong = new Set<string>(), answered = new Set<string>();
  const note = (type: string, value: unknown, at: string) => check(type, value, at).forEach(line => wrong.add(line.replace(/\[\d+\]/g, '[]')));
  const guarded: Http = async request => {
    const route = routeOf(request), known = routes[route], response = await http(request);
    if (!known) wrong.add(`${route} is not in the list`);
    if (!known || known.reply === 'bytes') return response;
    const good = response.status >= 200 && response.status < 300;
    return {
      ...response,
      async text() {
        const text = await response.text();
        if (good) answered.add(route);
        note(good ? known.reply! : (known.errors?.[response.status] ?? list.errors[response.status] ?? list.errors['*']!), JSON.parse(text), `${route} ${response.status}:`);
        return text;
      },
      async *stream() {
        const parser = new SseParser();
        for await (const chunk of response.stream()) {
          for (const { name, data } of parser.push(chunk)) {
            if (!known.events?.[name]) continue;
            answered.add(`${route} ${name}`);
            note(known.events[name], JSON.parse(data), `${route}, event ${name}:`);
          }
          yield chunk;
        }
      },
    };
  };
  return { http: guarded, wrong, answered };
}

function good<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new Error(`${reply.status} ${reply.failure}: ${reply.error}`);
  return reply.data;
}

const read = async (response: HttpResponse) => {
  try {
    for await (const _ of response.stream());
  } catch {
    return;
  }
};

async function walk(api: Api, write: Write, idle: string) {
  const abort = new AbortController();
  const reading = [read(await api.events(abort.signal))];
  good(await api.version());
  good(await api.pairMode());
  const state = good(await api.state());
  for (const { name } of state.runtime.sessions) {
    reading.push(read(await api.live(name, abort.signal)));
    const page = good(await api.transcript(name, { n: 200 }));
    await api.transcript(name, { ver: page.ver });
    const first = page.turns?.[0];
    if (page.sessionId && first) await api.past(name, { sid: page.sessionId, before: first.id, ts: first.ts });
    const tools = (page.turns ?? []).flatMap(turn => turn.steps ?? []).filter(step => step.k === 'tool');
    for (const { id } of tools) await api.tool(id, { session: name });
  }
  await api.tool('toolu_nobody', { session: idle });
  const { plans } = good(await api.plans());
  for (const { id } of plans) good(await api.plan(id));
  for (const { id, waiting } of plans) for (const { id: q } of waiting) await api.planAnswer(id, q, 'Yes');
  good(await api.watching('phone-1', idle, true));
  good(await api.claudeSeen(idle));
  good(await api.pasteImage(new ArrayBuffer(12), { ext: 'jpg', session: idle }));
  good(await api.voice());
  good(await api.warmVoice());
  good(await api.transcribe(new ArrayBuffer(4000), { lang: 'en' }));
  await api.pushKey();
  await api.pushSubscribe({ endpoint: 'https://push.example/1', keys: { p256dh: 'a', auth: 'b' } }, 'Phone');
  await api.pushUnsubscribe('https://push.example/1');
  await api.pushIosSubscribe({ token: 'ab'.repeat(32), key: Buffer.alloc(32).toString('base64'), env: 'sandbox', label: 'Phone' });
  await api.pushIosUnsubscribe('ab'.repeat(32));
  await api.codexModels('codex');

  for (const { name, claude } of state.runtime.sessions) {
    const ask = claude?.ask;
    if (ask?.kind === 'question') await api.hlAnswer(name, ask.rid, 'deny', undefined, 'No');
    else if (ask) await api.answer(name, ask.at, 'allow');
  }
  for (const { id, kind } of state.secrets ?? []) await write(`secret/${id}/${kind === 'secret' ? 'answer' : 'decline'}`, kind === 'secret' ? { value: 'demo' } : {});
  await write('secret/none/answer', { value: 'demo' });
  await write('secret/none/decline', {});
  good(await api.send(idle, 'Go on', 'one'));
  await api.schedule(idle, ['Later'], 'two');
  for (const { id } of good(await api.state()).claude!.schedule!) await api.scheduleRemove(id);
  await api.schedule(idle, ['Later']);
  for (const { id } of good(await api.state()).claude!.schedule!) await api.scheduleNow(id);
  await api.stop(idle);
  good(await api.chatNew({ cwd: state.projects[0]!.path, text: 'Hello' }));
  good(await api.sideOpen(idle));
  good(await api.state());
  const file = await api.locate('/home/demo/Downloads/cover-notes.md');
  if (file.ok) good(await api.read(file.data.id, file.data.rel));
  const paired = good(await api.pair('BEAST234', 'Phone'));
  await api.pairRemove(paired.id);
  return { stop: () => abort.abort(), done: Promise.all(reading) };
}

describe('the routes', () => {
  test('are the ones the app calls, with the names it sends', async () => {
    const calls: HttpRequest[] = [];
    const ports: Pick<Ports, 'http' | 'after'> = {
      async http(request) {
        calls.push(request);
        return { status: 200, headers: {}, text: async () => '{}', async *stream() {} };
      },
      after: () => () => {},
    };
    const api = createApi(ports, { url: 'https://server.example', token: 'a' }), write = createWrite(ports, { url: 'https://server.example', token: 'a' });
    const { signal } = new AbortController(), bytes = new ArrayBuffer(1);
    const every: { [name in keyof Api]: () => unknown } = {
      version: () => api.version(),
      pairMode: () => api.pairMode(),
      pair: () => api.pair('a', 'b'),
      pairRemove: () => api.pairRemove('a'),
      state: () => api.state(),
      events: () => api.events(signal),
      live: () => api.live('a', signal),
      transcript: () => api.transcript('a', { n: 1, ver: 'b' }),
      past: () => api.past('a', { sid: 'b', before: 'c', ts: 1, n: 1 }),
      tool: () => Promise.all([api.tool('a', { session: 'b' }), api.tool('a', { file: 'b' })]),
      send: () => api.send('a', 'b', 'c'),
      schedule: () => api.schedule('a', ['b'], 'c'),
      scheduleNow: () => api.scheduleNow('a'),
      scheduleRemove: () => api.scheduleRemove('a'),
      stop: () => api.stop('a'),
      hlAnswer: () => api.hlAnswer('a', 'b', 'allow', { c: 'd' }, 'e', 'session'),
      answer: () => api.answer('a', 1, 'allow'),
      chatNew: () => api.chatNew({ target: { kind: 'project', id: 'a' }, cwd: 'b', account: 'c', text: 'd', empty: true, model: 'e', effort: 'f' }),
      sideOpen: () => api.sideOpen('a'),
      codexModels: () => api.codexModels('a'),
      plans: () => api.plans(),
      plan: () => api.plan('a/b'),
      planAnswer: () => api.planAnswer('a/b', 'c', 'd'),
      watching: () => api.watching('a', 'b', true),
      claudeSeen: () => api.claudeSeen('a'),
      pasteImage: () => api.pasteImage(bytes, { ext: 'a', name: 'b', session: 'c' }),
      voice: () => api.voice(),
      warmVoice: () => api.warmVoice(),
      transcribe: () => api.transcribe(bytes, { lang: 'a', retry: true, redo: true }),
      pushKey: () => api.pushKey(),
      pushSubscribe: () => api.pushSubscribe({ endpoint: 'a', keys: { p256dh: 'b', auth: 'c' } }, 'd'),
      pushUnsubscribe: () => api.pushUnsubscribe('a'),
      pushIosSubscribe: () => api.pushIosSubscribe({ token: 'a', key: 'b', env: 'sandbox', label: 'c' }),
      pushIosUnsubscribe: () => api.pushIosUnsubscribe('a'),
      locate: () => api.locate('a'),
      read: () => api.read('a', 'b'),
      fileUrl: () => ports.http({ method: 'GET', url: api.fileUrl('a', 'b') }),
      imageUrl: () => ports.http({ method: 'GET', url: api.imageUrl('a') }),
      iconUrl: () => ports.http({ method: 'GET', url: api.iconUrl('/api/icon/a?v=1') }),
      headers: () => api.headers(),
    };
    for (const call of Object.values(every)) await call();
    await write('secret/a/answer', { value: 'b' });
    await write('secret/a/decline', {});

    const sent: Record<string, Set<string>> = {};
    for (const call of calls) {
      const names = (sent[routeOf(call)] ??= new Set());
      for (const name of new URL(call.url).searchParams.keys()) names.add(name);
      if (typeof call.body === 'string') Object.keys(JSON.parse(call.body)).forEach(name => names.add(name));
    }
    expect(Object.keys(sent).sort()).toEqual(Object.keys(routes).sort());
    const outside: Record<string, string[]> = { 'POST transcribe': ['lag'], 'GET icon/:project': ['v'], 'GET locate-file?image=1': ['image'] };
    for (const [route, names] of Object.entries(sent)) {
      const { query = [], body = [] } = routes[route]!, listed = [...query, ...(body === 'bytes' ? [] : body)];
      expect([route, [...new Set([...names, ...(outside[route] ?? [])])].sort()]).toEqual([route, [...new Set([...listed, ...(outside[route] ?? [])])].sort()]);
    }
  });
});

describe('the fixture server', () => {
  let server: ChildProcess, url: string;
  beforeAll(async () => {
    server = spawn('node', [join(import.meta.dir, '../tools/fixtures.js'), '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
    url = await new Promise<string>(done => server.stdout!.once('data', line => done(String(line).trim())));
  });
  afterAll(() => {
    server?.kill();
  });

  test('sends what the app reads on every route and stream', async () => {
    const { http, wrong, answered } = guard(async ({ url: to, ...init }) => {
      const response = await fetch(to, init);
      return { status: response.status, headers: Object.fromEntries(response.headers), text: () => response.text(), stream: () => response.body as unknown as AsyncIterable<Uint8Array> };
    });
    const ports = { http, after: () => () => {} };
    const api = createApi(ports, { url, token: TOKEN });
    void read(await api.live('claude-atlas-api', new AbortController().signal));
    await fetch(`${url}/_ask`);
    const { stop, done } = await walk(api, createWrite(ports, { url, token: TOKEN }), 'claude-northwind-app-2');
    await fetch(`${url}/_gone`);
    const wanted = Object.entries(routes).flatMap(([route, { reply, events = {} }]) => (reply === 'bytes' ? [] : reply ? [route] : Object.keys(events).filter(name => name !== 'ping').map(name => `${route} ${name}`)));
    for (let i = 0; i < 100 && wanted.some(name => !answered.has(name)); i++) await new Promise(next => setTimeout(next, 40));
    stop();
    await done;
    expect([...wrong]).toEqual([]);
    expect(wanted.filter(name => !answered.has(name))).toEqual([]);
  }, 30_000);
});

describe('the demo server', () => {
  test('sends what the app reads, apart from what it leaves out', async () => {
    const timers = new Set<() => void>();
    const demo = createDemo({
      now: () => Date.parse('2026-03-02T10:00:00Z'),
      after(_: number, fn: () => void) {
        timers.add(fn);
        return () => void timers.delete(fn);
      },
      newId: () => crypto.randomUUID(),
      phase: { current: () => 'active', onChange: () => () => {} },
    } as unknown as Ports);
    const { http, wrong, answered } = guard(demo.ports.http);
    const ports = { http, after: () => () => {} };
    const { stop } = await walk(createApi(ports, DEMO_SERVER), createWrite(ports, DEMO_SERVER), 'claude-blog-theme');
    for (let i = 0; i < 200; i++) {
      for (const fn of [...timers]) {
        timers.delete(fn);
        fn();
      }
      await new Promise(next => setImmediate(next));
    }
    stop();
    expect([...wrong].filter(line => !LEFT_OUT.test(line))).toEqual([]);
    expect(answered.size).toBeGreaterThan(30);
  });
});
