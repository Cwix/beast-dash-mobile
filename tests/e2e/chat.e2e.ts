import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { createApi, type Api } from '../../src/core/api';
import { ASK_GAP_MS, asksOf, createAsks } from '../../src/core/ask';
import { createCache } from '../../src/core/cache';
import { createChat, streamOver } from '../../src/core/chat';
import { pair } from '../../src/core/client';
import { createConnection } from '../../src/core/connection';
import type { Chat, ChatState, Connection, Server, Turn } from '../../src/core/contract';
import { createOutbox, createWrite } from '../../src/core/outbox';
import { rowsOf } from '../../src/core/rows';
import { realServer, type RealServer, type SeededChat } from '../../tools/real-server';
import { testPorts, until, type TestPorts } from './ports';

setDefaultTimeout(30_000);

interface Phone {
  ports: TestPorts;
  server: Server;
  api: Api;
  connection: Connection;
  chat(name: string): Chat;
  close(): void;
}

let real: RealServer;
let phone: Phone;
let opened: Chat[] = [];

async function newPhone(clockAhead = 0): Promise<Phone> {
  const ports = testPorts(clockAhead);
  const server = await pair(ports, real.url, await real.code(), 'e2e phone');
  if ('error' in server) throw new Error(server.message);
  const api = createApi(ports, server);
  const connection = createConnection(ports);
  const write = createWrite(ports, server);
  const stored = createCache(ports.kv);
  const onUnpaired = () => connection.retry();
  const outbox = createOutbox({ ports, write, link: connection.link, onUnpaired });
  connection.start();
  await until('a live connection', () => connection.link() === 'live');
  return {
    ports,
    server,
    api,
    connection,
    close: () => connection.stop(),
    chat(name) {
      const asks = createAsks({ ports, write, link: () => chat.state().link, onUnpaired });
      const chat: Chat = createChat(name, {
        ports,
        api,
        connection,
        stream: streamOver(ports, server),
        outbox,
        ask: {
          asks(pending) {
            const list = asksOf(name, pending);
            asks.set(name, list);
            return list;
          },
          answer: ({ session, rid, decision, answers, message }) => asks.answer(session, rid, decision, answers, message),
        },
        cache: { read: session => stored.chat(server.url, session), write: (session, page, at) => stored.saveChat(server.url, session, page, at) },
      });
      opened.push(chat);
      return chat;
    },
  };
}

const textOf = (turn: Turn) => turn.text ?? (turn.steps ?? []).flatMap(step => (step.k === 'text' ? [step.text] : [])).join('\n');
const linesOf = (state: ChatState) => state.turns.map(turn => `${turn.role}: ${textOf(turn)}`);
const count = (state: ChatState, text: string) => linesOf(state).join('\n').split(text).length - 1;

async function open(chat: SeededChat, on = phone): Promise<{ chat: Chat; frames: ChatState[] }> {
  const view = on.chat(chat.name);
  const frames: ChatState[] = [];
  view.subscribe(() => frames.push(view.state()));
  view.open();
  await until('an open chat', () => view.state().loaded && view.state().link === 'live');
  return { chat: view, frames };
}

const quiet = (chat: Chat) => until('a finished turn', () => !chat.state().working && !chat.state().live && chat.state().turns.at(-1)?.role === 'assistant');

beforeAll(async () => {
  real = await realServer();
  phone = await newPhone();
});

afterEach(() => {
  for (const chat of opened) chat.close();
  opened = [];
});

afterAll(async () => {
  phone?.close();
  await real?.close();
});

describe('chat', () => {
  test('a live answer grows, ends once and never blinks', async () => {
    const { chat, frames } = await open(await real.newChat());
    const text = 'word '.repeat(300).trim();
    expect((await chat.send(text, 'now')).state).toBe('sent');
    await until('live text', () => chat.state().live?.steps.length);
    expect(chat.state().working).toBe(true);
    await quiet(chat);
    await Bun.sleep(700);
    expect(linesOf(chat.state())).toEqual([`user: ${text}`, `assistant: Echo: ${text}`]);
    expect(chat.state().outbox).toEqual([]);
    expect(chat.state().queued).toEqual([]);
    const lengths = frames.map(frame => {
      const live = (frame.live?.steps ?? []).flatMap(step => (step.k === 'text' ? [step.text] : [])).join('');
      return (live + frame.turns.filter(turn => turn.role === 'assistant').map(textOf).join('')).length;
    });
    expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
    expect(Math.max(...lengths)).toBe(`Echo: ${text}`.length);
    const keys = frames.map(frame => rowsOf(frame).filter(row => row.kind === 'para').map(row => row.key).join());
    expect(new Set(keys.filter(Boolean)).size).toBe(1);
  });

  test('an answer whose transcript comes 0.9 s late stays on the screen', async () => {
    const { chat, frames } = await open(await real.newChat());
    await chat.send('late transcript', 'now');
    await until('the transcript', () => chat.state().turns.some(turn => turn.role === 'assistant'));
    const first = frames.findIndex(frame => frame.live);
    expect(first).toBeGreaterThan(-1);
    for (const frame of frames.slice(first)) expect(Number(!!frame.live) + frame.turns.filter(turn => turn.role === 'assistant').length).toBe(1);
    await quiet(chat);
  });

  test('a message sent while a tool runs goes into the same turn once', async () => {
    const { chat } = await open(await real.newChat());
    await chat.send('slow', 'now');
    await until('the running tool', () => chat.state().live?.steps.some(step => step.k === 'tool'));
    expect((await chat.send('and one more thing', 'now')).state).toBe('sent');
    await quiet(chat);
    await until('nothing waiting', () => !chat.state().queued.length && !chat.state().outbox.length);
    expect(linesOf(chat.state()).filter(line => line.startsWith('user: '))).toEqual(['user: slow', 'user: and one more thing']);
  });

  test('a message the transcript cuts at 4000 characters is still recognised', async () => {
    const { chat } = await open(await real.newChat());
    const text = `slow${'y '.repeat(2_100)}end`;
    await chat.send(text, 'now');
    await quiet(chat);
    await until('no outbox row', () => !chat.state().outbox.length && !chat.state().queued.length);
    expect(chat.state().turns.filter(turn => turn.role === 'user')).toHaveLength(1);
    expect(textOf(chat.state().turns.at(-1)!)).toBe(`Echo: ${text}`);
  });

  test('a claude that crashes shows an error, and the next message works', async () => {
    const { chat } = await open(await real.newChat());
    await chat.send('die', 'now');
    await until('the error', () => chat.state().error && !chat.state().working && !chat.state().live);
    expect(count(chat.state(), 'Dying')).toBe(1);
    await chat.send('hello there', 'now');
    await until('the next answer', () => count(chat.state(), 'Echo: hello there') === 1);
    expect(chat.state().error).toBeNull();
  });

  test('a chat stopped on the server is not live and not working', async () => {
    const seeded = await real.newChat();
    const { chat } = await open(seeded);
    await chat.send('hang', 'now');
    await until('a working chat', () => chat.state().working);
    await real.call('POST', 'stop', { session: seeded.name });
    await until('the session gone from the list', () => !phone.connection.sessions().some(session => session.name === seeded.name));
    await until('a quiet chat', () => !chat.state().working && !chat.state().live);
    expect(linesOf(chat.state())[0]).toBe('user: hang');
    expect((await chat.send('hello there', 'now')).state).toBe('failed');
  });

  for (const ahead of[300_000, -300_000]) {
    test(`a phone clock ${ahead / 1_000} s off does not leave a sent message behind`, async () => {
      const other = await newPhone(ahead);
      const { chat } = await open(await real.newChat(), other);
      await chat.send('hello there', 'now');
      await quiet(chat);
      await Bun.sleep(1_000);
      other.close();
      expect(linesOf(chat.state())).toEqual(['user: hello there', 'assistant: Echo: hello there']);
      expect(chat.state().queued).toEqual([]);
      expect(chat.state().outbox).toEqual([]);
    });
  }

  test('a chat opened in the middle shows the whole answer', async () => {
    const seeded = await real.newChat();
    const text = 'word '.repeat(300).trim();
    await createWrite(phone.ports, phone.server)('send', { session: seeded.name, text });
    await Bun.sleep(300);
    const { chat, frames } = await open(seeded);
    expect(frames.some(frame => frame.live)).toBe(true);
    await quiet(chat);
    expect(linesOf(chat.state())).toEqual([`user: ${text}`, `assistant: Echo: ${text}`]);
  });

  test('older pages reach the first turn in order', async () => {
    const seeded = await real.newChat();
    const start = Date.now() - 3_600_000;
    real.seed(
      seeded,
      Array.from({ length: 40 }, (_, i) => [
        { type: 'user', timestamp: new Date(start + i * 10_000).toISOString(), message: { role: 'user', content: `Question ${i}.` } },
        { type: 'assistant', timestamp: new Date(start + i * 10_000 + 1_000).toISOString(), message: { id: `msg-${i}`, role: 'assistant', model: 'claude-fake-1', content: [{ type: 'text', text: `Answer ${i}.` }] } },
      ]).flat(),
    );
    const { chat } = await open(seeded);
    await until('the last page', () => chat.state().turns.length === 40);
    expect(chat.state().older).toBe('more');
    for (let pages = 0; chat.state().older === 'more' && pages < 10; pages++) {
      await chat.older();
      await Bun.sleep(40);
    }
    expect(chat.state().older).toBe('none');
    expect(linesOf(chat.state())).toEqual(Array.from({ length: 40 }, (_, i) => [`user: Question ${i}.`, `assistant: Answer ${i}.`]).flat());
  });

  test('queue, send now, remove and stop', async () => {
    const { chat } = await open(await real.newChat());
    await chat.send('hang', 'now');
    await until('a working chat', () => chat.state().working);
    for (const text of ['queued one', 'queued two', 'queued three']) await chat.send(text, 'queue');
    const queued = await until('three queued', () => (chat.state().queued.length === 3 ? chat.state().queued : null));
    expect(queued.map(message => [message.text, message.from])).toEqual([['queued one', 'schedule'], ['queued two', 'schedule'], ['queued three', 'schedule']]);
    expect(chat.state().outbox).toEqual([]);
    await chat.dequeue(queued[1]!.id);
    await chat.sendQueued(queued[2]!.id);
    await until('one queued and one in the inbox', () => chat.state().queued.map(message => message.from).sort().join() === 'inbox,schedule');
    expect(chat.sendQueued(queued[2]!.id)).rejects.toThrow();
    await chat.stop();
    await until('the queued message in the chat', async () => {
      await real.tick();
      await Bun.sleep(350);
      return count(chat.state(), 'user: queued one') === 1;
    });
    await quiet(chat);
    await until('an empty queue', () => !chat.state().queued.length && !chat.state().outbox.length);
    expect(count(chat.state(), 'queued two')).toBe(0);
    expect(linesOf(chat.state()).filter(line => line.startsWith('user: ') && line.includes('queued three'))).toHaveLength(1);
  });

  test('a message whose reply is lost turns into a normal message', async () => {
    const { chat } = await open(await real.newChat());
    phone.ports.loseReplyOf('/api/send');
    expect((await chat.send('lost reply', 'now')).state).toBe('unconfirmed');
    await quiet(chat);
    await until('no outbox row', () => !chat.state().outbox.length);
    expect(linesOf(chat.state())).toEqual(['user: lost reply', 'assistant: Echo: lost reply']);
  });

  test('a stopped turn is not working any more', async () => {
    const { chat } = await open(await real.newChat());
    await chat.send('hang', 'now');
    await until('a working chat', () => chat.state().working);
    await chat.stop();
    await until('a quiet chat', () => !chat.state().working && !chat.state().live);
    await Bun.sleep(500);
    expect(chat.state().working).toBe(false);
  });

  test('a new conversation after /clear keeps the old one above it', async () => {
    const { chat } = await open(await real.newChat());
    await chat.send('before the clear', 'now');
    await quiet(chat);
    await chat.send('/clear', 'now');
    await chat.send('after the clear', 'now');
    await until('the new answer', () => count(chat.state(), 'Echo: after the clear') === 1);
    await quiet(chat);
    expect(linesOf(chat.state()).filter(line => !line.includes('/clear'))).toEqual([
      'user: before the clear',
      'assistant: Echo: before the clear',
      'event: New conversation',
      'user: after the clear',
      'assistant: Echo: after the clear',
    ]);
  });
});

describe('asks in the chat', () => {
  test('two phones see a permission; the late one hears already-answered or gone', async () => {
    const seeded = await real.newChat();
    const other = await newPhone();
    const mine = (await open(seeded)).chat;
    const theirs = (await open(seeded, other)).chat;
    await mine.send('perm', 'now');
    const ask = await until('the ask', () => mine.state().asks[0]);
    await until('the ask on the other phone', () => theirs.state().asks[0]);
    expect(ask).toMatchObject({ kind: 'permission', tool: 'Write' });
    await Bun.sleep(ASK_GAP_MS + 50);
    const replies = await Promise.all([mine.answer(ask.rid, 'allow'), theirs.answer(ask.rid, 'allow')]);
    expect(replies.filter(reply => reply.ok)).toHaveLength(1);
    expect(replies.find(reply => !reply.ok)).toMatchObject({ reason: 'already-answered' });
    await until('no ask on both', () => !mine.state().asks.length && !theirs.state().asks.length);
    expect(await theirs.answer(ask.rid, 'allow')).toMatchObject({ ok: false });
    await quiet(mine);
    other.close();
  });

  test('a question and a plan', async () => {
    const { chat } = await open(await real.newChat());
    await chat.send('ask', 'now');
    const question = await until('the question', () => chat.state().asks[0]);
    if (question.kind !== 'question') throw new Error(question.kind);
    await Bun.sleep(ASK_GAP_MS + 50);
    expect(await chat.answer(question.rid, 'allow', { [question.questions[0]!.question]: 'Blue' })).toEqual({ ok: true });
    await until('the answer', () => count(chat.state(), 'Blue') > 0);
    await quiet(chat);
    await chat.send('exitplan', 'now');
    const plan = await until('the plan', () => chat.state().asks[0]);
    if (plan.kind !== 'plan') throw new Error(plan.kind);
    expect(plan.plan).not.toBe('');
    await Bun.sleep(ASK_GAP_MS + 50);
    expect(await chat.answer(plan.rid, 'allow')).toEqual({ ok: true });
    await until('no ask', () => !chat.state().asks.length);
    await quiet(chat);
  });
});

describe('the server goes away', () => {
  test('a restart during a permission keeps the ask, and it can be answered after it', async () => {
    const { chat } = await open(await real.newChat());
    await chat.send('perm', 'now');
    const ask = await until('the ask', () => chat.state().asks[0]);
    await real.stop();
    await until('a lost link', () => chat.state().link !== 'live');
    expect(await chat.answer(ask.rid, 'allow')).toMatchObject({ ok: false, reason: 'not-live' });
    expect(chat.state().turns.length).toBeGreaterThan(0);
    await real.start();
    await until('a live chat', () => chat.state().link === 'live', 15_000);
    await until('the same ask', () => chat.state().asks[0]?.rid === ask.rid);
    await Bun.sleep(ASK_GAP_MS + 50);
    expect(await chat.answer(ask.rid, 'allow')).toEqual({ ok: true });
    await quiet(chat);
    expect(count(chat.state(), 'user: perm')).toBe(1);
  });

  test('a restart during a long answer loses and repeats nothing', async () => {
    const { chat } = await open(await real.newChat());
    const text = 'word '.repeat(500).trim();
    await chat.send(text, 'now');
    await until('live text', () => chat.state().live?.steps.length);
    await real.stop();
    await real.start();
    await until('a live chat', () => chat.state().link === 'live', 15_000);
    await quiet(chat);
    await Bun.sleep(700);
    expect(linesOf(chat.state())).toEqual([`user: ${text}`, `assistant: Echo: ${text}`]);
  });

  test('unpairing reaches an open chat', async () => {
    const other = await newPhone();
    const { chat } = await open(await real.newChat(), other);
    await real.call('POST', 'pair/remove', { id: other.server.deviceId });
    await until('unpaired', () => chat.state().link === 'unpaired');
    expect((await chat.send('no', 'now')).state).toBe('failed');
    other.close();
  });
});
