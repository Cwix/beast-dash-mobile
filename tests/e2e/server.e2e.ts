import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { createApi, type Api } from '../../src/core/api';
import { pair } from '../../src/core/client';
import { createConnection } from '../../src/core/connection';
import type { Connection, DashState, Server } from '../../src/core/contract';
import { covers, heldOf, isAnswerOf } from '../../src/core/live';
import { createOutbox, createWrite, queuedMessages, type Outbox, type Write } from '../../src/core/outbox';
import { realServer, type RealServer, type SeededChat } from '../../tools/real-server';
import { tail, testPorts, until, type Tail, type TestPorts } from './ports';

setDefaultTimeout(30_000);

let real: RealServer;
let ports: TestPorts;
let server: Server;
let api: Api;
let connection: Connection;

const pairNew = async (own: TestPorts) => {
  const reply = await pair(own, real.url, await real.code(), 'e2e phone');
  if ('error' in reply) throw new Error(reply.message);
  return reply;
};
const post: Write = (path, body) => createWrite(ports, server)(path, body);
const getState = (token: string) => ports.http({ method: 'GET', url: `${server.url}/api/state`, headers: { authorization: `Bearer ${token}` } });
const stateOf = async (): Promise<DashState> => {
  const response = await getState(server.token);
  expect(response.status).toBe(200);
  return JSON.parse(await response.text());
};
const ANSWERED = /^(no such request|that question is no longer open)/;
const claudeOf = (name: string) => connection.sessions().find(session => session.name === name)?.claude;
const jobs = () => connection.state()?.claude.schedule ?? [];
const follow = (chat: SeededChat) => tail(signal => api.live(chat.name, signal));
const ready = async (chat: SeededChat) => {
  const stream = await follow(chat);
  await until('the first snapshot', () => stream.live().heard);
  return stream;
};
const results = (stream: Tail) => stream.events.filter(event => event.name === 'result');
const turnsOf = async (chat: SeededChat, n = 40) => {
  const page = await api.transcript(chat.name, { n });
  if (!page.ok) throw new Error(page.error);
  return page.data.turns ?? [];
};
const textsOf = async (chat: SeededChat) => (await turnsOf(chat)).filter(turn => turn.role === 'user').map(turn => turn.text);
const outboxFor = (chat: SeededChat, stream: Tail): Outbox & { look(): Promise<void> } => {
  const outbox = createOutbox({ ports, write: createWrite(ports, server), link: () => connection.link() });
  return Object.assign(outbox, {
    look: async () => outbox.observe(chat.name, { turns: await turnsOf(chat), inbox: stream.live().inbox, jobs: jobs() }),
  });
};

beforeAll(async () => {
  real = await realServer();
  ports = testPorts();
  server = await pairNew(ports);
  api = createApi(ports, server);
  connection = createConnection(ports);
  connection.start();
  await until('a live connection', () => connection.link() === 'live');
});

afterAll(async () => {
  connection?.stop();
  await real?.close();
});

describe('pairing', () => {
  test('a wrong code is refused and a code works once', async () => {
    const own = testPorts();
    expect(await pair(own, real.url, 'AAAA-AAAA', 'e2e')).toMatchObject({ error: 'bad-code', status: 400 });
    const code = await real.code();
    expect(await pair(own, real.url, code, 'e2e')).toMatchObject({ url: real.url });
    expect(await pair(testPorts(), real.url, code, 'e2e')).toMatchObject({ error: 'bad-code', status: 400 });
  });

  test('an unknown token is unpaired in the api and in the connection', async () => {
    const own = testPorts();
    const stranger = { ...server, token: 'x'.repeat(43) };
    await own.secrets.write(stranger);
    expect((await getState(stranger.token)).status).toBe(401);
    expect(await createApi(own, stranger).plans()).toMatchObject({ ok: false, failure: 'unpaired', status: 401 });
    const refused = createConnection(own);
    refused.start();
    await until('unpaired', () => refused.link() === 'unpaired');
    refused.stop();
  });

  test('no request carries a cookie or an origin', () => {
    const names = ports.requests.flatMap(request => Object.keys(request.headers));
    expect(names).not.toContain('cookie');
    expect(names).not.toContain('origin');
  });
});

describe('state and patches', () => {
  test('patches bring the client to the state the server has', async () => {
    const seen: number[] = [];
    const stop = connection.subscribe(() => seen.push(connection.state()?.seq ?? -1));
    const before = connection.state()!.seq!;
    const chat = await real.newChat('hello there');
    await until('the new chat in the list', () => claudeOf(chat.name)?.lastMessage === 'Echo: hello there');
    await until('the server state', async () => {
      const full = await stateOf();
      return Bun.deepEquals(stable(full), stable(connection.state()!));
    });
    stop();
    expect(connection.state()!.seq!).toBeGreaterThan(before);
    expect(ports.requests.filter(request => request.path === '/api/events')).toHaveLength(1);
    expect(seen.length).toBeGreaterThan(0);
  });
});

function stable(state: DashState) {
  return {
    projects: state.projects,
    settings: state.settings,
    sessions: state.runtime.sessions.map(({ name, project, label, cwd, claude }) => ({ name, project, label, cwd, claude: claude && { state: claude.state, sessionId: claude.sessionId, lastMessage: claude.lastMessage, ask: claude.ask } })),
  };
}

describe('transcript', () => {
  test('a second read with ver says same', async () => {
    const chat = await real.newChat('hello there');
    await until('the finished turn', async () => (await turnsOf(chat)).length === 2);
    const quiet = await until('a stable version', async () => {
      const first = await api.transcript(chat.name, { n: 40 });
      const second = first.ok ? await api.transcript(chat.name, { n: 40, ver: first.data.ver }) : first;
      return second.ok && second.data.same ? second.data : null;
    });
    expect(quiet.turns).toBeUndefined();
  });

  test('older pages follow each other without a gap or a repeat', async () => {
    const chat = await real.newChat();
    await until('the chat in the state', () => claudeOf(chat.name)?.sessionId === chat.sessionId);
    const start = Date.now() - 3_600_000;
    real.seed(
      chat,
      Array.from({ length: 60 }, (_, i) => [
        { type: 'user', timestamp: new Date(start + i * 10_000).toISOString(), message: { role: 'user', content: `Question ${i}` } },
        { type: 'assistant', timestamp: new Date(start + i * 10_000 + 1_000).toISOString(), message: { id: `msg-${i}`, role: 'assistant', model: 'claude-fake-1', content: [{ type: 'text', text: `Answer ${i}` }] } },
      ]).flat(),
    );
    const page = await until('the seeded transcript', async () => {
      const reply = await api.transcript(chat.name, { n: 40 });
      return reply.ok && reply.data.turns?.length === 40 ? reply.data : null;
    });
    expect(page).toMatchObject({ total: 120, more: false });
    let turns = page.turns!;
    for (let pages = 0, more = true; more && pages < 10; pages++) {
      const first = turns[0]!;
      const older = await api.past(chat.name, { sid: chat.sessionId, before: first.id, ts: first.ts, n: 40 });
      if (!older.ok) throw new Error(older.error);
      turns = [...older.data.turns, ...turns];
      more = older.data.more;
    }
    expect(turns.filter(turn => turn.role === 'user').map(turn => turn.text)).toEqual(Array.from({ length: 60 }, (_, i) => `Question ${i}`));
    expect(new Set(turns.map(turn => turn.id)).size).toBe(120);
  });
});

describe('tool detail', () => {
  test('a tool call that failed can be opened', async () => {
    const chat = await real.newChat();
    const at = { timestamp: new Date().toISOString() };
    real.seed(chat, [
      { ...at, type: 'user', message: { role: 'user', content: 'Run it' } },
      { ...at, type: 'assistant', message: { id: 'msg-1', role: 'assistant', model: 'claude-fake-1', content: [{ type: 'tool_use', id: 'toolu_failed', name: 'Bash', input: { command: 'false' } }] } },
      { ...at, type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_failed', is_error: true, content: 'Exit code 1' }] } },
    ]);
    await until('the seeded chat', async () => (await turnsOf(chat)).length === 2);
    expect(await api.tool('toolu_failed', { session: chat.name })).toMatchObject({ ok: true, data: { id: 'toolu_failed', error: true, cmd: 'false', out: 'Exit code 1' } });
  });
});

describe('live answer', () => {
  test('a snapshot in the middle plus deltas give the whole answer, and the transcript covers it', async () => {
    const chat = await real.newChat();
    const first = await ready(chat);
    const text = 'word '.repeat(300).trim();
    expect(await post('send', { session: chat.name, text })).toMatchObject({ kind: 'ok', reply: { ok: true } });
    await until('the first text', () => (first.live().turn?.text.length ?? 0) > 200);
    const late = await ready(chat);
    const joined = late.events.find(event => event.name === 'snapshot')!.body.turn.text.length;
    await until('both ends', () => results(first).length && results(late).length);
    expect(joined).toBeGreaterThan(0);
    expect(joined).toBeLessThan(text.length);
    for (const stream of [first, late]) {
      const [ended] = stream.live().ended;
      const [held] = heldOf(stream.live());
      expect(ended?.text).toBe(`Echo: ${text}`);
      expect(stream.live().turn).toBeNull();
      const answers = (await turnsOf(chat)).filter(turn => isAnswerOf(held!, turn));
      expect(covers(answers, ended!)).toBe(true);
      stream.close();
    }
  });

  test('a finished turn still has since and no dur in the transcript', async () => {
    const chat = await real.newChat('hello there');
    const page = await until('the finished turn', async () => {
      const reply = await api.transcript(chat.name, { n: 40 });
      return reply.ok && reply.data.turns?.length === 2 && claudeOf(chat.name)?.doneAt ? reply.data : null;
    });
    expect(page.turns![1]!.dur).toBeUndefined();
    expect(page.since).toBeNumber();
  });
});

describe('writing', () => {
  test('send goes out, is taken from the inbox and leaves the outbox', async () => {
    const chat = await real.newChat();
    const stream = await ready(chat);
    const outbox = outboxFor(chat, stream);
    expect((await outbox.send(chat.name, 'first message', 'now')).state).toBe('sent');
    await until('the answer', () => results(stream).length === 1);
    await outbox.look();
    expect(outbox.items(chat.name)).toEqual([]);
    expect(await textsOf(chat)).toEqual(['first message']);
    stream.close();
  });

  test('a send whose reply is lost is not repeated and is confirmed by the transcript', async () => {
    const chat = await real.newChat();
    const stream = await ready(chat);
    const outbox = outboxFor(chat, stream);
    ports.loseReplyOf('/api/send');
    expect((await outbox.send(chat.name, 'lost reply', 'now')).state).toBe('unconfirmed');
    await until('the answer', () => results(stream).length === 1);
    await outbox.look();
    expect(outbox.items(chat.name)).toEqual([]);
    expect(await textsOf(chat)).toEqual(['lost reply']);
    stream.close();
  });

  test('queue waits for the turn, send now jumps in, remove takes it out', async () => {
    const chat = await real.newChat();
    const stream = await ready(chat);
    const outbox = outboxFor(chat, stream);
    await post('send', { session: chat.name, text: 'hang' });
    await until('a working chat', () => claudeOf(chat.name)?.state === 'working');
    for (const text of ['queued one', 'queued two', 'queued three']) expect((await outbox.send(chat.name, text, 'queue')).state).toBe('sent');
    const queued = await until('three queued messages', () => {
      const list = queuedMessages(jobs(), chat.name);
      return list.length === 3 ? list : null;
    });
    await outbox.look();
    expect(queued.map(message => message.text)).toEqual(['queued one', 'queued two', 'queued three']);
    expect(outbox.items(chat.name)).toEqual([]);

    expect(await outbox.removeQueued(chat.name, queued[1]!.id)).toEqual({ ok: true });
    expect(await outbox.sendQueued(chat.name, queued[2]!.id)).toEqual({ ok: true });
    await until('one left', () => queuedMessages(jobs(), chat.name).length === 1);
    expect(stream.live().inbox.map(message => message.text)).toContain('queued three');
    await outbox.look();
    expect(await outbox.sendQueued(chat.name, queued[2]!.id)).toMatchObject({ ok: false, reason: 'gone' });
    expect(await post('schedule-now', { id: queued[2]!.id })).toMatchObject({ kind: 'refused', status: 404 });

    expect(await outbox.stop(chat.name)).toEqual({ ok: true });
    await until('the stopped turn', () => results(stream).some(event => event.body.interrupted));
    await until('the queue to run', async () => {
      await real.tick();
      return (await textsOf(chat)).includes('queued one');
    });
    await until('an empty queue', () => queuedMessages(jobs(), chat.name).length === 0);
    await until('quiet', () => stream.live().state === 'idle');
    await outbox.look();
    expect(outbox.items(chat.name)).toEqual([]);
    const texts = await textsOf(chat);
    expect(texts).not.toContain('queued two');
    expect(texts.join('\n').match(/queued three/g)).toHaveLength(1);
    expect(texts.join('\n').match(/queued one/g)).toHaveLength(1);
    stream.close();
  });

  test('stop ends the turn as interrupted', async () => {
    const chat = await real.newChat();
    const stream = await ready(chat);
    await post('send', { session: chat.name, text: 'hang' });
    await until('a working chat', () => stream.live().state === 'working');
    expect(await post('key', { session: chat.name, key: 'esc' })).toMatchObject({ kind: 'ok' });
    const end = await until('the result', () => results(stream)[0]);
    expect(end.body.interrupted).toBe(true);
    await until('an idle chat', () => claudeOf(chat.name)?.state !== 'working');
    expect(stream.live().turn).toBeNull();
    stream.close();
  });
});

describe('asks', () => {
  const asked = async (text: string) => {
    const chat = await real.newChat();
    const stream = await ready(chat);
    await post('send', { session: chat.name, text });
    const request = await until('the ask', () => stream.live().pending[0]);
    await until('the ask in the list', () => claudeOf(chat.name)?.ask?.rid === request.rid);
    return { chat, stream, request };
  };

  test('a permission is answered once; the second answer is already-answered', async () => {
    const { chat, stream, request } = await asked('perm');
    expect(request).toMatchObject({ kind: 'permission', tool: 'Write' });
    expect(claudeOf(chat.name)?.needsYou).toBe(true);
    expect(await post('hl-answer', { session: chat.name, rid: request.rid, decision: 'allow' })).toMatchObject({ kind: 'ok' });
    expect(await post('hl-answer', { session: chat.name, rid: request.rid, decision: 'allow' })).toMatchObject({ kind: 'refused', status: 409, error: expect.stringMatching(ANSWERED) });
    await until('the end', () => results(stream).length === 1);
    expect(stream.live().pending).toEqual([]);
    await until('the list', () => !claudeOf(chat.name)?.ask);
    stream.close();
  });

  test('two devices answer at the same moment and only one wins', async () => {
    const { chat, stream, request } = await asked('perm');
    const other = createWrite(ports, await pairNew(testPorts()));
    const replies = await Promise.all([post('hl-answer', { session: chat.name, rid: request.rid, decision: 'allow' }), other('hl-answer', { session: chat.name, rid: request.rid, decision: 'deny' })]);
    expect(replies.map(reply => (reply.kind === 'refused' && ANSWERED.test(reply.error) ? reply.status : reply.kind)).sort()).toEqual([409, 'ok']);
    stream.close();
  });

  test('a question takes the chosen answer', async () => {
    const { chat, stream, request } = await asked('ask');
    const question = request.questions![0]!;
    expect(question.options.map(option => option.label)).toEqual(['Red', 'Blue']);
    expect(await post('hl-answer', { session: chat.name, rid: request.rid, decision: 'allow', answers: { [question.question]: 'Blue' } })).toMatchObject({ kind: 'ok' });
    await until('the end', () => results(stream).length === 1);
    expect(results(stream)[0]!.body.text).toContain('Blue');
    stream.close();
  });

  test('a plan comes as a question without questions, with the plan in the input', async () => {
    const { chat, stream, request } = await asked('exitplan');
    expect(request).toMatchObject({ kind: 'question', tool: 'ExitPlanMode' });
    expect(request.questions).toBeUndefined();
    expect(request.input?.plan).toBeString();
    expect(await post('hl-answer', { session: chat.name, rid: request.rid, decision: 'allow' })).toMatchObject({ kind: 'ok' });
    await until('the end', () => results(stream).length === 1);
    stream.close();
  });
});

describe('server restart', () => {
  test('the answer goes on, the list comes back and a new stream has the whole text', async () => {
    const chat = await real.newChat();
    const stream = await ready(chat);
    await post('send', { session: chat.name, text: 'hang' });
    await until('a working chat', () => claudeOf(chat.name)?.state === 'working');
    await real.stop();
    await until('a lost link', () => connection.link() !== 'live');
    expect(connection.sessions().some(session => session.name === chat.name)).toBe(true);
    expect(connection.savedAt()).toBeNumber();
    await until('the end of the old stream', () => stream.ended());
    await real.start();
    await until('a live link', () => connection.link() === 'live', 15_000);
    expect(claudeOf(chat.name)?.state).toBe('working');
    const again = await ready(chat);
    expect(again.live().state).toBe('working');
    expect(await post('key', { session: chat.name, key: 'esc' })).toMatchObject({ kind: 'ok' });
    await until('the end', () => results(again).length === 1);
    again.close();
  });
});

describe('unpairing', () => {
  test('a removed device loses its stream, its list link and its writes', async () => {
    const own = testPorts();
    const device = await pairNew(own);
    const link = createConnection(own);
    link.start();
    await until('a live link', () => link.link() === 'live');
    const chat = await real.newChat();
    const stream = await tail(signal => createApi(own, device).live(chat.name, signal));
    await real.call('POST', 'pair/remove', { id: device.deviceId });
    await until('unpaired', () => link.link() === 'unpaired');
    await until('the end of the stream', () => stream.ended());
    expect(await createWrite(own, device)('send', { session: chat.name, text: 'no' })).toMatchObject({ kind: 'unpaired' });
    expect(connection.link()).toBe('live');
    link.stop();
  });
});
