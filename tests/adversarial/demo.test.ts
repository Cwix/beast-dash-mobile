import { afterAll, expect, spyOn, test } from 'bun:test';
import { createApi } from '../../src/core/api';
import { asksOf, createAsks } from '../../src/core/ask';
import { createChat, streamOver, type ChatParts } from '../../src/core/chat';
import { createConnection } from '../../src/core/connection';
import type { PendingRequest } from '../../src/core/contract';
import { DEMO_SERVER, createDemo } from '../../src/core/demo';
import { createOutbox, createWrite } from '../../src/core/outbox';
import { rowsOf } from '../../src/core/rows';
import { Clock, PhaseSwitch, rng, seeds } from './kit';

const network = spyOn(globalThis, 'fetch').mockImplementation((() => {
  throw new Error('The demo used the network');
}) as unknown as typeof fetch);
afterAll(() => network.mockRestore());

let ids = 0;
const base = () => {
  const clock = new Clock();
  const phase = new PhaseSwitch();
  return { clock, phase, now: clock.now, after: clock.after, newId: () => `id-${++ids}` };
};

const paths = ['events', 'hl-live/', 'transcript/', 'transcript-past/', 'transcript-tool/', 'send', 'schedule', 'schedule-now', 'schedule-remove', 'key', 'hl-answer', 'answer', 'chat-new', 'watching', 'claude-seen',
  'claude-label', 'paste-image', 'transcribe', 'transcribe/warm', 'pair', 'push/key', 'push-subscribe', 'constructor', '__proto__', 'toString', 'nothing', ''];
const odd = [null, 0, -1, 1e9, '', ' ', 'esc', 'allow', 'deny', 'claude-todo-api', 'claude-photo-sorter', '__proto__', [], {}, [null], ['x'], { kind: 'project', id: 'none' }, true];
const names = ['session', 'text', 'rid', 'decision', 'answers', 'choice', 'since', 'prompts', 'id', 'key', 'target', 'cwd', 'label', 'active'];

test('the demo server answers any request without an exception', async () => {
  const problems: string[] = [];
  for (const seed of seeds(150)) {
    const r = rng(seed);
    const b = base();
    const demo = createDemo(b);
    for (let i = 0; i < 25; i++) {
      const method = r.pick(['GET', 'POST'] as const);
      const path = r.pick(paths) + (r.chance(0.5) ? r.pick(['claude-todo-api', '__proto__', '%20']) : '');
      const query = r.chance(0.5) ? `?n=${r.pick(['-1', 'x', '0', '9999'])}&id=${r.pick(['', 'x', '__proto__'])}&before=nope` : '';
      const body = JSON.stringify(Object.fromEntries(names.filter(() => r.chance(0.5)).map((name) => [name, r.pick(odd)])));
      const abort = new AbortController();
      try {
        const reply = await demo.ports.http({ method, url: `${DEMO_SERVER.url}/api/${path}${query}`, headers: {}, ...(method === 'POST' ? { body } : {}), signal: abort.signal });
        JSON.parse((await reply.text()) || '{}');
      } catch (error) {
        problems.push(`seed ${seed}: ${method} ${path}${query} ${method === 'POST' ? body : ''}: ${error}`);
      }
      abort.abort();
      if (r.chance(0.3)) await b.clock.advance(r.int(2000));
    }
    demo.close();
    await b.clock.advance(1000);
    if (b.clock.pending()) problems.push(`seed ${seed}: ${b.clock.pending()} timers left`);
  }
  expect(problems.slice(0, 4)).toEqual([]);
}, 60000);

test('the real app on the demo: send, queue, stop, answer and sleep in any order end well', async () => {
  const problems: string[] = [];
  for (const seed of seeds(60)) {
    const r = rng(seed);
    const b = base();
    const demo = createDemo(b);
    const { ports } = demo;
    const connection = createConnection(ports);
    const write = createWrite(ports, DEMO_SERVER);
    const outbox = createOutbox({ ports, write, link: () => connection.link() });
    connection.start();
    await b.clock.advance(200);
    const name = r.pick(connection.sessions()).name;
    const asks = createAsks({ ports, write, link: () => chat.state().link });
    const ask = { ...asks, asks: (pending: PendingRequest[]) => { const all = asksOf(name, pending); asks.set(name, all); return all; } };
    const saved = new Map<string, unknown>();
    const cache = { read: (one: string) => saved.get(one) ?? null, write: (one: string, value: unknown) => void saved.set(one, value) };
    const chat = createChat(name, { ports, api: createApi(ports, DEMO_SERVER), connection, stream: streamOver(ports, DEMO_SERVER), outbox, ask, cache } as unknown as ChatParts);
    const steps: string[] = [name];
    const sent: string[] = [];
    chat.subscribe(() => {
      const keys = rowsOf(chat.state()).map((row) => row.key);
      if (new Set(keys).size !== keys.length) problems.push(`seed ${seed}: a row key twice (${steps})`);
    });
    chat.open();
    await b.clock.advance(300);
    for (let i = 0; i < 15; i++) {
      const action = r.pick(['send', 'queue', 'stop', 'answer', 'sleep', 'time', 'time', 'time'] as const);
      steps.push(action);
      if (action === 'send' || action === 'queue') {
        const text = `message ${seed} ${i}`;
        sent.push(text);
        void outbox.send(name, text, action === 'send' ? 'now' : 'queue');
      }
      if (action === 'stop') void outbox.stop(name);
      const [open] = chat.state().asks;
      if (action === 'answer' && open) void asks.answer(name, open.rid, r.pick(['allow', 'deny'] as const));
      if (action === 'sleep') {
        b.phase.set('background');
        await b.clock.advance(r.pick([1000, 60_000]));
        b.phase.set('active');
      }
      await b.clock.advance(action === 'time' ? r.pick([500, 5000]) : 20);
    }
    for (let i = 0; i < 30; i++) {
      const [open] = chat.state().asks;
      if (open) await Promise.race([asks.answer(name, open.rid, 'deny'), b.clock.advance(1000)]);
      await b.clock.advance(20_000);
    }
    const state = chat.state();
    const users = state.turns.filter((turn) => turn.role === 'user').map((turn) => turn.text);
    const wrong = sent.filter((text) => users.filter((one) => one === text).length !== 1);
    if (wrong.length) problems.push(`seed ${seed}: not exactly once: ${wrong} (${steps})`);
    if (state.outbox.length || state.queued.length) problems.push(`seed ${seed}: outbox ${JSON.stringify(state.outbox.map((one) => one.state))}, queued ${state.queued.length} (${steps})`);
    if (state.working || state.live || state.asks.length) problems.push(`seed ${seed}: never ended (${steps})`);
    chat.close();
    connection.stop();
    demo.close();
    await b.clock.advance(1000);
    if (b.clock.pending()) problems.push(`seed ${seed}: ${b.clock.pending()} timers left`);
  }
  expect({ count: problems.length, first: problems.slice(0, 4) }).toEqual({ count: 0, first: [] });
}, 60000);

test('after close nothing answers and nothing runs', async () => {
  const b = base();
  const demo = createDemo(b);
  const reply = await demo.ports.http({ method: 'GET', url: `${DEMO_SERVER.url}/api/events`, headers: {} });
  const read = (async () => { for await (const _ of reply.stream()) continue; })().catch(() => 'closed');
  demo.close();
  expect(await read).toBe('closed');
  await b.clock.advance(120_000);
  expect(b.clock.pending()).toBe(0);
  expect(demo.ports.http({ method: 'GET', url: `${DEMO_SERVER.url}/api/state`, headers: {} })).rejects.toThrow();
  expect(network).not.toHaveBeenCalled();
});
