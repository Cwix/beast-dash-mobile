import { expect, test } from 'bun:test';
import { createApi } from '../../src/core/api';
import { asksOf, createAsks } from '../../src/core/ask';
import { createCache } from '../../src/core/cache';
import { createChat, streamOver, type ChatParts } from '../../src/core/chat';
import type { DashState, InboxMessage, Link, LiveTool, PendingRequest, Session, Step, Turn } from '../../src/core/contract';
import { createOutbox, createWrite } from '../../src/core/outbox';
import { rowsOf } from '../../src/core/rows';
import { Kv, SERVER, Stream, rng, seeds, settle, world, type Reply } from './kit';

let chats = 0;

const setup = (options: { kv?: Kv; name?: string } = {}) => {
  const name = options.name ?? `claude-chat-${++chats}`;
  const server = {
    sid: 'sid-1', turns: [] as Turn[], old: [] as { sid: string; turns: Turn[] }[], inbox: [] as InboxMessage[], pending: [] as PendingRequest[],
    state: 'idle' as 'idle' | 'working', since: null as number | null, turn: null as { startedAt: number; text: string; tools: LiveTool[] } | null,
  };
  const net = { transcript: 'ok' as 'ok' | 'fail' | 'hang', live: 'ok' as 'ok' | 'fail', send: 'ok' as 'ok' | 'lost-after' | 'lost-before' };
  let streams: Stream[] = [];
  let count = 0;
  let file: Turn[] = [];
  const page = (turns: Turn[]) => JSON.parse(JSON.stringify(turns.map((turn) => ({ ...turn, h: String(Bun.hash(JSON.stringify(turn))) })))) as Turn[];
  const emit = (ev: string, data: object = {}) => {
    for (const stream of streams) stream.event(ev, { ev, ...data });
  };
  const w = world((req, path, query): Reply | Promise<Reply> => {
    if (path.startsWith('/api/hl-live/')) {
      if (net.live === 'fail') return { status: 503, text: '' };
      const stream = new Stream();
      streams.push(stream);
      stream.event('snapshot', { ev: 'snapshot', v: 4, sessionId: server.sid, state: server.state, since: server.since, turn: server.turn, pending: server.pending, inbox: server.inbox });
      return { stream };
    }
    if (path.startsWith('/api/transcript-past/')) {
      const files = [...server.old, { sid: server.sid, turns: file }];
      const from = files.findIndex((one) => one.sid === query.get('sid'));
      for (let i = from; i >= 0; i--) {
        const { sid, turns } = files[i]!;
        const before = i === from && query.get('before');
        const found = before ? turns.findIndex((turn) => turn.id === before) : turns.length;
        const end = found < 0 ? turns.findLastIndex((turn) => turn.ts && turn.ts <= Number(query.get('ts'))) + 1 : found;
        const start = Math.max(0, end - Number(query.get('n')));
        if (end) return { json: { turns: page(turns.slice(start, end)), more: start > 0 || i > 0, cover: found < 0, file: `/x/${sid}.jsonl` } };
      }
      return { json: { turns: [], more: false } };
    }
    if (path.startsWith('/api/transcript/')) {
      if (net.transcript === 'fail') throw new Error('reset');
      if (net.transcript === 'hang') return new Promise<Reply>(() => {});
      const turns = page(file);
      const ver = String(Bun.hash(JSON.stringify([server.sid, turns])));
      if (query.get('v') === ver) return { json: { same: true } };
      return { json: { total: turns.length, turns: turns.slice(-Number(query.get('n'))), more: false, ver, sessionId: server.sid, file: `/x/${server.sid}.jsonl`, past: server.old.length > 0, cwd: '/x' } };
    }
    if (path === '/api/send') {
      if (net.send === 'lost-before') throw new Error('reset');
      const message = { id: `m-${++count}`, text: (JSON.parse(String(req.body)) as { text: string }).text, at: w.clock.now() };
      server.inbox = [...server.inbox, message];
      emit('inbox', { inbox: server.inbox });
      if (net.send === 'lost-after') throw new Error('reset');
      return { json: { ok: true, id: message.id } };
    }
    if (path === '/api/hl-answer') {
      const { rid } = JSON.parse(String(req.body)) as { rid: string };
      if (!server.pending.some((one) => one.rid === rid)) return { status: 409, json: { ok: false, error: 'no such request' } };
      resolve(rid);
    }
    return { json: { ok: true } };
  }, { kv: options.kv });

  const resolve = (rid: string) => {
    server.pending = server.pending.filter((one) => one.rid !== rid);
    emit('resolved', { rid });
  };
  const link = { now: 'live' as Link };
  const listeners = new Set<() => void>();
  const connection = {
    link: () => link.now,
    sessions: () => [{ name, claude: { mode: 'chat', state: server.state } }] as unknown as Session[],
    state: () => ({ claude: { schedule: [] } }) as unknown as DashState,
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    retry: () => {},
  };
  const running = { alive: true };
  const ports = { ...w.ports, http: ((req) => (running.alive ? w.ports.http(req) : new Promise(() => {}))) as typeof w.ports.http };
  const write = createWrite(ports, SERVER);
  const outbox = createOutbox({ ports, write, link: () => link.now });
  const asks = createAsks({ ports, write, link: () => chat.state().link });
  const cache = createCache(ports.kv);
  const known = { asks: '' };
  const parts = {
    ports, api: createApi(ports, SERVER), connection, stream: streamOver(ports, SERVER), outbox,
    ask: {
      asks: (pending: PendingRequest[]) => { const all = asksOf(name, pending); asks.set(name, all); known.asks = JSON.stringify(all); return all; },
      set: asks.set,
      answer: (...args: unknown[]) => typeof args[0] === 'string' ? asks.answer(...(args as Parameters<typeof asks.answer>)) : ((one) => asks.answer(name, one.rid, one.decision, one.answers, one.message))(args[0] as { rid: string; decision: 'allow'; answers?: Record<string, string>; message?: string }),
    },
    cache: { read: (one: string) => cache.chat(SERVER.url, one), write: (one: string, value: unknown, at: number) => cache.saveChat(SERVER.url, one, value, at) },
  } as unknown as ChatParts;
  const chat = createChat(name, parts);

  const own = () => file.at(-1);
  const flush = () => { file = server.turns.map((turn) => ({ ...turn, steps: turn.steps?.map((step) => ({ ...step })) })); };
  const begin = () => {
    if (server.turn) return server.turn;
    server.turn = { startedAt: w.clock.now(), text: '', tools: [] };
    return server.turn;
  };
  const act = {
    flush,
    user(text: string) {
      server.inbox = [...server.inbox, { id: `m-${++count}`, text, at: w.clock.now() }];
      emit('inbox', { inbox: server.inbox });
    },
    async take() {
      const [first, ...rest] = server.inbox;
      if (!first || server.state === 'working') return;
      server.state = 'working';
      server.since = w.clock.now();
      emit('state', { state: 'working', since: server.since });
      server.turns = [...server.turns, { id: `u-${chats}-${++count}`, role: 'user', ts: w.clock.now(), text: first.text }];
      server.inbox = rest;
      emit('inbox', { inbox: rest });
      await w.clock.advance(5);
      begin();
      server.turns = [...server.turns, { id: `a-${chats}-${++count}`, role: 'assistant', ts: w.clock.now(), steps: [] }];
    },
    say(text: string, block: boolean) {
      if (server.state !== 'working') return;
      const turn = begin();
      const steps = server.turns.at(-1)!.steps!;
      const last = steps.at(-1);
      const starts = block || last?.k !== 'text';
      if (starts && turn.text) { turn.text += '\n\n'; emit('block'); }
      turn.text += text;
      emit('delta', { text });
      if (starts) steps.push({ k: 'text', text });
      else (last as { text: string }).text += text;
    },
    tool() {
      if (server.state !== 'working') return;
      const turn = begin();
      const id = `tool-${chats}-${++count}`;
      turn.tools = [...turn.tools, { id, name: 'Bash', what: 'ls', at: w.clock.now() } as unknown as LiveTool];
      emit('tool', { id, name: 'Bash', what: 'ls', at: w.clock.now() });
      server.turns.at(-1)!.steps!.push({ k: 'tool', id, name: 'Bash', what: 'ls' });
    },
    toolDone() {
      const open = server.turn?.tools.find((one) => !one.done);
      if (!open) return;
      open.done = true;
      emit('tool-done', { id: open.id, error: false });
      for (const step of server.turns.at(-1)!.steps!) if (step.k === 'tool' && step.id === open.id) step.done = true;
    },
    finish() {
      if (server.state !== 'working') return;
      const ms = w.clock.now() - (server.turn?.startedAt ?? w.clock.now());
      server.turn = null;
      emit('result', { subtype: 'success', ms });
      server.state = 'idle';
      server.since = w.clock.now();
      emit('state', { state: 'idle', since: server.since });
      for (const { rid } of server.pending) resolve(rid);
      w.clock.after(count % 7 * 300, flush);
    },
    clear() {
      if (server.state === 'working') return;
      flush();
      server.old = [...server.old, { sid: server.sid, turns: server.turns }];
      server.sid = `sid-after-${++count}`;
      server.turns = [];
      flush();
    },
    ask() {
      const req: PendingRequest = { rid: `r-${++count}`, kind: 'permission', tool: 'Bash', input: { command: `do ${count}` }, at: w.clock.now() };
      server.pending = [...server.pending, req];
      emit('pending', { req });
    },
    resolve() {
      if (server.pending[0]) resolve(server.pending[0].rid);
    },
    repeat() {
      for (const stream of streams) stream.event('snapshot', { ev: 'snapshot', v: 4, sessionId: server.sid, state: server.state, since: server.since, turn: server.turn, pending: server.pending, inbox: server.inbox });
    },
    cutStream(how: 'end' | 'fail') {
      for (const stream of streams) stream[how]();
      streams = [];
    },
    mute() {
      streams = [];
    },
    ping() {
      for (const stream of streams) stream.push(': ping\n\nevent: ping\ndata: {}\n\n');
    },
    gone(forgotten: boolean) {
      emit('gone', { forgotten });
      if (forgotten) act.cutStream('end');
      else w.clock.after(400, act.repeat);
    },
    connection(next: Link) {
      link.now = next;
      for (const fn of [...listeners]) fn();
    },
  };
  return { ...w, name, server, chat, net, act, own, outbox, asks, streams: () => streams, kill: () => { running.alive = false; } };
};

type Chatting = ReturnType<typeof setup>;

const WORD = /w-\d+/g;
const wordsOf = (steps: Step[] | undefined) => (steps ?? []).flatMap((step) => (step.k === 'text' ? (step.text.match(WORD) ?? []) : [step.id]));
const shownWords = (s: Chatting) => {
  const { turns, live } = s.chat.state();
  return [...turns.flatMap((turn) => wordsOf(turn.steps)), ...wordsOf(live?.steps)];
};
const shownUsers = (s: Chatting) => {
  const state = s.chat.state();
  return [...state.turns.filter((turn) => turn.role === 'user').map((turn) => turn.text!), ...state.queued.map((one) => one.text), ...state.outbox.map((one) => one.text)];
};
const twice = (list: string[]) => [...new Set(list.filter((one, i) => list.indexOf(one) !== i))];

const quiet = async (s: Chatting, rounds: number) => {
  s.net.transcript = 'ok';
  s.net.live = 'ok';
  s.net.send = 'ok';
  s.phase.set('active');
  s.act.connection('live');
  for (let i = 0; i < 20; i++) {
    s.act.finish();
    await s.act.take();
    s.act.ping();
    await s.clock.advance(500);
  }
  s.act.finish();
  s.act.flush();
  for (let i = 0; i < rounds; i++) {
    s.act.ping();
    await s.clock.advance(10_000);
  }
};

const CALM = ['send', 'web', 'take', 'take', 'say', 'say', 'say', 'say', 'block', 'tool', 'tool-done', 'finish', 'flush', 'flush', 'time', 'time', 'long', 'repeat', 'ask', 'resolve'] as const;
const ROUGH = [...CALM, 'cut', 'cut', 'mute', 'gone', 'background', 'active', 'no-transcript', 'transcript', 'no-live', 'live', 'lost-send'] as const;

const storm = async (seed: number, actions: readonly string[]) => {
  const r = rng(seed);
  const s = setup();
  const steps: string[] = [];
  const problems: string[] = [];
  const everShown = new Set<string>();
  let words = 0;
  let cleared = false;
  const check = () => {
    const state = s.chat.state();
    const now = shownWords(s);
    const at = `after ${steps.length} steps`;
    if (twice(now).length) problems.push(`${at}: shown twice: ${twice(now)}`);
    if (twice(shownUsers(s)).length) problems.push(`${at}: message shown twice: ${twice(shownUsers(s))}`);
    const keys = twice(rowsOf(state).map((row) => row.key));
    if (keys.length) problems.push(`${at}: row key twice: ${keys}`);
    const have = new Set(now);
    const lost = [...everShown].filter((one) => !have.has(one));
    if (lost.length && !cleared) problems.push(`${at}: disappeared: ${lost}`);
    everShown.clear();
    for (const one of now) everShown.add(one);
  };
  s.chat.subscribe(check);
  s.chat.open();
  await s.clock.advance(100);
  for (let i = 0; i < 40; i++) {
    const action = r.pick(actions);
    steps.push(action);
    if (action === 'send' || action === 'lost-send') {
      s.net.send = action === 'send' ? 'ok' : 'lost-after';
      void s.chat.send(`phone ${++words}`, 'now');
    }
    if (action === 'web') s.act.user(`web ${++words}`);
    if (action === 'take') await s.act.take();
    if (action === 'say' || action === 'block') s.act.say(`w-${++words} `, action === 'block');
    if (action === 'tool') s.act.tool();
    if (action === 'tool-done') s.act.toolDone();
    if (action === 'finish') s.act.finish();
    if (action === 'flush') s.act.flush();
    if (action === 'time') { s.act.ping(); await s.clock.advance(r.pick([20, 200, 1000])); }
    if (action === 'long') for (let n = 0; n < 5; n++) { s.act.ping(); await s.clock.advance(6000); }
    if (action === 'repeat') s.act.repeat();
    if (action === 'ask') s.act.ask();
    if (action === 'resolve') s.act.resolve();
    if (action === 'cut') s.act.cutStream(r.pick(['end', 'fail'] as const));
    if (action === 'mute') s.act.mute();
    if (action === 'gone') s.act.gone(r.chance(0.5));
    if (action === 'background' || action === 'active') s.phase.set(action);
    if (action === 'no-transcript') s.net.transcript = r.pick(['fail', 'hang'] as const);
    if (action === 'transcript') s.net.transcript = 'ok';
    if (action === 'no-live') s.net.live = 'fail';
    if (action === 'live') s.net.live = 'ok';
    if (action === 'clear') { cleared = true; s.act.clear(); }
    await s.clock.advance(1 + r.int(30));
  }
  await quiet(s, cleared ? 40 : 12);
  const state = s.chat.state();
  const truth = s.server.turns.flatMap((turn) => wordsOf(turn.steps));
  const have = shownWords(s);
  const missing = truth.filter((one) => !have.includes(one));
  if (missing.length) problems.push(`end: missing ${missing}`);
  if (state.live) problems.push('end: still a live answer');
  if (state.link !== 'live') problems.push(`end: link ${state.link}`);
  if (state.working) problems.push('end: still working');
  if (state.queued.length || state.outbox.length) problems.push(`end: ${state.queued.length} queued, ${state.outbox.length} in the outbox`);
  if (state.asks.map((one) => one.rid).join() !== s.server.pending.map((one) => one.rid).join()) problems.push('end: other requests than the server has');
  const users = s.server.turns.filter((turn) => turn.role === 'user').map((turn) => turn.text!);
  const lostUsers = users.filter((one) => !shownUsers(s).includes(one));
  if (lostUsers.length) problems.push(`end: messages missing ${lostUsers}`);
  if (s.clock.pending() > 12) problems.push(`end: ${s.clock.pending()} timers left`);
  s.chat.close();
  return problems.length ? [`seed ${seed}: ${problems.slice(0, 2).join(' | ')} (${steps.join(',')})`] : [];
};

const sum = async (count: number, actions: readonly string[]) => {
  const found: string[] = [];
  for (const seed of seeds(count)) found.push(...(await storm(seed, actions)));
  return { count: found.length, first: found.slice(0, 3) };
};

test('a calm chat: nothing twice, nothing disappears, the end is what the server has', async () => {
  expect(await sum(120, CALM)).toEqual({ count: 0, first: [] });
}, 60000);

test('the same with cuts, silence, sleep and failing reads', async () => {
  expect(await sum(150, ROUGH)).toEqual({ count: 0, first: [] });
}, 60000);

test('the same with /clear', async () => {
  expect(await sum(120, [...ROUGH, 'clear', 'clear'])).toEqual({ count: 0, first: [] });
}, 60000);

test('a message whose answer was lost, run just before /clear on the web, is not offered as "Not confirmed"', async () => {
  const s = setup();
  s.act.user('hello');
  await s.act.take();
  s.act.finish();
  s.act.flush();
  s.chat.open();
  await s.clock.advance(5000);
  s.net.send = 'lost-after';
  s.act.mute();
  void s.chat.send('deploy it', 'now');
  await s.clock.advance(5);
  s.phase.set('background');
  await s.act.take();
  s.act.say('w-1', false);
  await s.clock.advance(5000);
  s.act.finish();
  await s.clock.advance(5000);
  s.act.clear();
  s.act.user('next task');
  await s.act.take();
  s.act.flush();
  await s.clock.advance(5000);
  s.phase.set('active');
  await s.clock.advance(20_000);
  const { turns, outbox } = s.chat.state();
  expect(turns.some((turn) => turn.text === 'deploy it')).toBe(true);
  expect(outbox.map((one) => `${one.text}: ${one.state}`)).toEqual([]);
});

test('a request answered on the web while the phone was cut off is off until the chat is live again', async () => {
  const s = setup();
  s.act.ask();
  s.chat.open();
  await s.clock.advance(1000);
  const [ask] = s.chat.state().asks;
  expect(ask).toBeDefined();
  s.net.live = 'fail';
  s.act.cutStream('fail');
  await s.clock.advance(100);
  expect((await s.chat.answer(ask!.rid, 'allow')).ok).toBe(false);
  expect(s.net.live).toBe('fail');
  expect(s.net && s.chat.state().link).not.toBe('live');
});

test('after "gone" nothing can be answered until a new snapshot', async () => {
  const s = setup();
  s.act.ask();
  s.chat.open();
  await s.clock.advance(1000);
  const [ask] = s.chat.state().asks;
  s.act.gone(false);
  await s.clock.advance(100);
  const result = await s.chat.answer(ask!.rid, 'allow');
  expect(result.ok).toBe(false);
});

test('an old page from the phone is marked as old until the server answered', async () => {
  const kv = new Kv();
  const name = `claude-chat-${++chats}`;
  const first = setup({ kv, name });
  first.act.user('hello');
  await first.act.take();
  first.act.say('w-1', false);
  first.act.finish();
  first.act.flush();
  first.chat.open();
  await first.clock.advance(1000);
  first.chat.close();
  const second = setup({ kv: kv.copy(), name });
  second.net.transcript = 'hang';
  second.net.live = 'fail';
  second.chat.open();
  await second.clock.advance(100);
  expect(second.chat.state().turns.length).toBeGreaterThan(0);
  expect(second.chat.state().savedAt).not.toBeNull();
  expect(second.chat.state().link).not.toBe('live');
});

test('a chat that was closed keeps no timer and asks the server nothing more', async () => {
  const s = setup();
  s.chat.open();
  await s.clock.advance(1000);
  s.chat.close();
  await settle();
  const calls = s.clock.now();
  await s.clock.advance(120_000);
  expect(s.clock.pending()).toBe(0);
  expect(s.streams().every((stream) => stream.closed)).toBe(true);
  expect(calls).toBeLessThan(s.clock.now());
});
