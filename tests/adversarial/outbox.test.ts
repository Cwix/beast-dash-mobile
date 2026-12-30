import { expect, test } from 'bun:test';
import type { InboxMessage, ScheduleJob, Turn } from '../../src/core/contract';
import { createOutbox, createWrite, type Outbox } from '../../src/core/outbox';
import { Kv, SERVER, TOKEN, rng, seeds, settle, watchLogs, world, type Reply, type Rng } from './kit';

const CHAT = 'claude-one';
const FATES = ['ok', 'ok', 'ok', 'lost-before', 'lost-after', 'hang-before', 'hang-after', 'silent-runner', 'refused', '502-before', '502-after', 'cut-reply'] as const;
type Fate = (typeof FATES)[number];

const cutText = (text: string) => (text.length > 4000 ? `${text.slice(0, 4000)}…` : text);

const setup = (options: { kv?: Kv; skew?: number } = {}) => {
  const server = { inbox: [] as InboxMessage[], turns: [] as Turn[], jobs: [] as ScheduleJob[], got: [] as string[] };
  let fate: () => Fate = () => 'ok';
  let count = 0;
  const w = world(async (req, path) => {
    const body = JSON.parse(String(req.body)) as { text?: string; prompts?: string[]; id?: string };
    const at = w.clock.now() + (options.skew ?? 0);
    const now = fate();
    if (now === 'lost-before') throw new Error('reset');
    if (now === 'hang-before') return new Promise<Reply>(() => {});
    if (now === '502-before') return { status: 502, text: '<html>bad gateway</html>' };
    if (now === 'refused') return { status: 409, json: { error: 'busy' } };
    if (now === 'silent-runner' && path !== '/api/send') return { status: 409, json: { error: 'busy' } };
    let reply: Reply = { status: 404, json: { error: 'unknown' } };
    if (path === '/api/send') {
      reply = { json: { ok: true, id: receive(body.text!, at) } };
      if (now === 'silent-runner') return { status: 400, json: { ok: false, error: 'runner did not answer' } };
    }
    if (path === '/api/schedule') {
      const job: ScheduleJob = { id: `j-${++count}`, session: CHAT, at, prompts: body.prompts!, idx: 0, createdAt: at, state: 'waiting', whenFree: true };
      server.jobs = [...server.jobs, job];
      reply = { json: { ok: true, job } };
    }
    if (path === '/api/schedule-now') {
      const job = server.jobs.find((one) => one.id === body.id);
      if (!job) return { status: 404, json: { error: 'gone' } };
      server.jobs = server.jobs.filter((one) => one !== job);
      reply = { json: { ok: true, id: receive(job.prompts.join('\n\n'), at) } };
    }
    if (path === '/api/schedule-remove') {
      server.jobs = server.jobs.filter((one) => one.id !== body.id);
      reply = { json: { ok: true } };
    }
    if (now === 'lost-after') throw new Error('reset');
    if (now === 'hang-after') return new Promise<Reply>(() => {});
    if (now === '502-after') return { status: 502, text: '' };
    if (now === 'cut-reply') return { status: 200, text: '{"ok":tr' };
    return reply;
  }, options);

  const receive = (text: string, at: number) => {
    const id = `m-${++count}`;
    server.got.push(text);
    server.inbox = [...server.inbox, { id, text, at }];
    return id;
  };
  const take = () => {
    const [first, ...rest] = server.inbox;
    if (!first) return;
    server.inbox = rest;
    server.turns = [...server.turns, { id: `u-${++count}`, role: 'user', text: cutText(first.text), ts: w.clock.now() + (options.skew ?? 0) }];
  };
  const runJob = () => {
    const job = server.jobs.find((one) => one.state === 'waiting');
    if (!job) return;
    server.jobs = server.jobs.map((one) => (one === job ? { ...job, state: 'sent', idx: 1, sentAt: w.clock.now() } : one));
    receive(job.prompts.join('\n\n'), w.clock.now() + (options.skew ?? 0));
  };
  let running = { alive: true };
  const kill = () => {
    running.alive = false;
  };
  const nothing = { turns: null as Turn[] | null, inbox: [] as InboxMessage[], taken: [] as InboxMessage[], jobs: undefined as ScheduleJob[] | undefined, ahead: undefined as number | undefined };
  let known = nothing;
  const see = (outbox: Outbox, ...what: ('turns' | 'inbox' | 'jobs')[]) => {
    if (what.includes('turns')) known.turns = server.turns;
    if (what.includes('jobs')) known.jobs = server.jobs;
    if (what.includes('inbox')) {
      known.taken = [...known.taken, ...known.inbox.filter((one) => !server.inbox.some((other) => other.id === one.id))];
      known.inbox = server.inbox;
    }
    const { turns, jobs, ahead } = known;
    if (!turns) return;
    const told = (message: InboxMessage) => turns.some((turn) => turn.text === cutText(message.text) && turn.ts! >= message.at - 5000);
    outbox.observe(CHAT, { turns, inbox: [...known.taken, ...known.inbox].filter((message) => !told(message)), ...(jobs && { jobs }), ...(ahead !== undefined && { ahead }) });
    known.ahead = undefined;
  };
  const start = (kv: Kv) => {
    const app = { alive: true };
    running = app;
    known = { ...nothing, ahead: Math.floor((w.clock.now() + (options.skew ?? 0)) / 1000) * 1000 - w.clock.now() };
    const http: typeof w.ports.http = (req) => (app.alive ? w.ports.http(req) : new Promise(() => {}));
    return createOutbox({ ports: { now: w.clock.now, newId: w.ports.newId, after: w.clock.after, kv }, write: createWrite({ http, after: w.clock.after }, SERVER), link: () => 'live' });
  };
  const drain = async (outbox: Outbox) => {
    for (let i = 0; i < 60 && (server.inbox.length || server.jobs.some((job) => job.state === 'waiting')); i++) {
      runJob();
      see(outbox, 'jobs');
      see(outbox, 'inbox');
      await w.clock.advance(300);
      take();
      see(outbox, 'inbox');
      see(outbox, 'turns');
    }
    see(outbox, 'turns', 'inbox', 'jobs');
    await settle();
  };
  return { ...w, server, take, runJob, start, kill, see, drain, receive, setFate: (next: () => Fate) => { fate = next; } };
};

const times = (list: string[], text: string) => list.filter((one) => one === text).length;
const unsure = (outbox: Outbox) => outbox.items(CHAT).filter((item) => item.state === 'unconfirmed');

const storm = async (seed: number, actions: readonly string[], skew = 0) => {
  const r: Rng = rng(seed);
  const s = setup({ skew });
  s.setFate(() => r.pick(FATES));
  let kv = new Kv();
  let outbox = s.start(kv);
  const meant: string[] = [];
  const steps: string[] = [];
  let unique = 0;
  for (let i = 0; i < 25; i++) {
    const action = r.pick(actions);
    steps.push(action);
    if (action === 'send' || action === 'queue' || action === 'double') {
      await s.clock.advance(1500);
      const text = r.chance(0.3) ? 'yes' : r.chance(0.1) ? `${unique++} ${"long ".repeat(900)}`.trim() : `text ${unique++}`;
      if (outbox.draft(CHAT).trim() !== text) meant.push(text);
      void outbox.send(CHAT, text, action === 'queue' ? 'queue' : 'now');
      if (action === 'double') void outbox.send(CHAT, text, 'now');
    }
    if (action === 'wait') await s.clock.advance(r.pick([10, 500, 21_000]));
    if (action === 'take') s.take();
    if (action === 'run') s.runJob();
    if (action === 'see-turns') s.see(outbox, 'turns');
    if (action === 'see-inbox') s.see(outbox, 'inbox');
    if (action === 'see-jobs') s.see(outbox, 'jobs');
    if (action === 'send-queued' || action === 'edit-queued') {
      const job = s.server.jobs.find((one) => one.state === 'waiting');
      if (job) void (action === 'send-queued' ? outbox.sendQueued(CHAT, job.id) : outbox.editQueued(CHAT, job.id));
    }
    if (action === 'kill') {
      s.kill();
      kv = kv.copy();
      outbox = s.start(kv);
    }
    await settle(10);
  }
  for (let i = 0; i < 12; i++) {
    await s.clock.advance(21_000);
    s.see(outbox, 'turns', 'inbox', 'jobs');
  }
  s.setFate(() => 'ok');
  await s.drain(outbox);
  const where = `seed ${seed}: ${steps.join(',')}`;
  const drafted = () => outbox.draft(CHAT).split('\n');
  const problems: string[] = [];
  for (const text of new Set(meant)) {
    const asked = times(meant, text);
    const got = times(s.server.got, text);
    const back = times(drafted(), text);
    const open = unsure(outbox).filter((item) => item.text === text).length;
    if (got > asked) problems.push(`"${text.slice(0, 12)}" reached the server ${got}x, asked ${asked}x`);
    else if (got + back + open < asked) problems.push(`"${text.slice(0, 12)}" is lost: asked ${asked}, server ${got}, draft ${back}, not confirmed ${open}`);
    else if (got + back + open > asked) problems.push(`"${text.slice(0, 12)}" offered again though it arrived: asked ${asked}, server ${got}, draft ${back}, not confirmed ${open}`);
  }
  return problems.map((problem) => `${problem} (${where})`);
};

const sum = async (count: number, actions: readonly string[], skew = 0) => {
  const found: string[] = [];
  for (const seed of seeds(count)) found.push(...(await storm(seed, actions, skew)));
  return found.sort((a, b) => a.length - b.length);
};

const PLAIN = ['send', 'send', 'double', 'wait', 'take', 'take', 'see-turns', 'see-inbox'] as const;

test('sends under every failure: each message arrives as often as it was asked, or is still offered', async () => {
  const found = await sum(250, PLAIN);
  expect({ count: found.length, first: found.slice(0, 3) }).toEqual({ count: 0, first: [] });
}, 30000);

test('the same with the app killed at random moments', async () => {
  const found = await sum(250, [...PLAIN, 'kill']);
  expect({ count: found.length, first: found.slice(0, 3) }).toEqual({ count: 0, first: [] });
}, 30000);

test('the same with queued messages that the server runs by itself', async () => {
  const found = await sum(250, [...PLAIN, 'queue', 'queue', 'run', 'see-jobs', 'kill']);
  expect({ count: found.length, first: found.slice(0, 3) }).toEqual({ count: 0, first: [] });
}, 30000);

test('the same with Send now on queued messages', async () => {
  const found = await sum(250, ['queue', 'queue', 'run', 'take', 'see-jobs', 'see-jobs', 'see-turns', 'see-inbox', 'send-queued', 'send-queued', 'wait', 'kill']);
  expect({ count: found.length, first: found.slice(0, 3) }).toEqual({ count: 0, first: [] });
}, 30000);

test('the same with Edit on queued messages', async () => {
  const found = await sum(250, ['queue', 'queue', 'run', 'take', 'see-jobs', 'see-jobs', 'see-turns', 'see-inbox', 'edit-queued', 'edit-queued', 'wait', 'kill']);
  expect({ count: found.length, first: found.slice(0, 3) }).toEqual({ count: 0, first: [] });
}, 30000);

const plan = (s: ReturnType<typeof setup>, ...fates: Fate[]) => s.setFate(() => fates.shift() ?? 'ok');

test('two identical queued messages, the first one lost: the second one does not confirm it', async () => {
  const s = setup();
  const outbox = s.start(new Kv());
  plan(s, 'lost-before', 'ok');
  await outbox.send(CHAT, 'yes', 'queue');
  await s.clock.advance(3000);
  await outbox.send(CHAT, 'yes', 'queue');
  await s.drain(outbox);
  expect(s.server.got).toEqual(['yes']);
  expect(unsure(outbox)).toHaveLength(1);
});

test('one queued message whose job and delivered text are both seen confirms one send, not two', async () => {
  const s = setup();
  const outbox = s.start(new Kv());
  plan(s, 'lost-after', 'lost-before');
  await outbox.send(CHAT, 'yes', 'queue');
  await s.clock.advance(3000);
  await outbox.send(CHAT, 'yes', 'queue');
  s.runJob();
  s.see(outbox, 'turns', 'inbox', 'jobs');
  await s.drain(outbox);
  expect(s.server.got).toEqual(['yes']);
  expect(unsure(outbox)).toHaveLength(1);
});

test('a lost message sent before the chat has loaded is not confirmed by the same text from 3 s earlier', async () => {
  const s = setup();
  const kv = new Kv();
  const first = s.start(kv);
  await first.send(CHAT, 'yes', 'now');
  await s.drain(first);
  s.kill();
  await s.clock.advance(2000);
  const outbox = s.start(kv.copy());
  plan(s, 'lost-before');
  await outbox.send(CHAT, 'yes', 'now');
  await s.drain(outbox);
  expect(s.server.got).toEqual(['yes']);
  expect(unsure(outbox)).toHaveLength(1);
});

test('back after six minutes, one delivered message does not confirm a lost one with the same text', async () => {
  const s = setup();
  const outbox = s.start(new Kv());
  s.see(outbox, 'turns', 'inbox', 'jobs');
  plan(s, 'lost-before', 'ok');
  await outbox.send(CHAT, 'yes', 'now');
  await s.clock.advance(3000);
  await outbox.send(CHAT, 'yes', 'now');
  s.take();
  await s.clock.advance(360_000);
  s.see(outbox, 'inbox');
  s.see(outbox, 'turns');
  await settle();
  expect(s.server.got).toEqual(['yes']);
  expect(unsure(outbox)).toHaveLength(1);
});

for (const size of [30_000, 600_000]) test(`a phone clock that is ${size / 1000} s fast or slow does not leave an arrived message as "Not confirmed"`, async () => {
  for (const skew of [-size, size]) {
    const s = setup({ skew });
    s.setFate(() => 'lost-after');
    const outbox = s.start(new Kv());
    await outbox.send(CHAT, 'deploy it', 'now');
    s.setFate(() => 'ok');
    await s.drain(outbox);
    expect(s.server.got, `server clock ${skew} ms off`).toEqual(['deploy it']);
    expect(unsure(outbox), `server clock ${skew} ms off`).toEqual([]);
  }
});

test('a clock set back between two sends does not swallow the second message', async () => {
  const s = setup();
  const outbox = s.start(new Kv());
  await outbox.send(CHAT, 'yes', 'now');
  s.clock.jump(-3_600_000);
  await outbox.send(CHAT, 'yes', 'now');
  await s.clock.advance(100);
  expect(s.server.got).toEqual(['yes', 'yes']);
});

test('killed before any write to the phone, the message is in the box, unconfirmed, or sent, exactly once', async () => {
  for (const fate of ['ok', 'lost-before', 'lost-after', 'refused'] as const) {
    for (const mode of ['now', 'queue'] as const) {
      for (let kill = 1; kill <= 8; kill++) {
        const s = setup();
        s.setFate(() => fate);
        const kv = new Kv();
        const outbox = s.start(kv);
        outbox.setDraft(CHAT, 'only once');
        let disk: Kv | null = null;
        let gotThen = 0;
        kv.writes = 0;
        kv.beforeWrite = (n) => {
          if (n !== kill) return;
          disk = kv.copy();
          gotThen = s.server.got.length + s.server.jobs.length;
        };
        await outbox.send(CHAT, 'only once', mode);
        await settle();
        if (!disk) continue;
        if (!gotThen) {
          s.server.got = [];
          s.server.inbox = [];
          s.server.jobs = [];
        }
        s.setFate(() => 'ok');
        const next = s.start(disk);
        await s.drain(next);
        const total = s.server.got.length + unsure(next).length + (next.draft(CHAT) === 'only once' ? 1 : 0);
        expect(total, `${fate} ${mode} killed at write ${kill}`).toBe(1);
      }
    }
  }
});

test('a broken outbox on the phone does not stop the chat from opening', () => {
  for (const broken of ['{', '5', '[]', 'null', '{"draft":5}', '{"entries":5}', '{"entries":[null]}', '{"entries":[{}],"pulls":[{}]}']) {
    const s = setup();
    const kv = new Kv();
    createSaved(kv, broken);
    const outbox = s.start(kv);
    expect(() => {
      outbox.items(CHAT);
      outbox.draft(CHAT).trim();
      outbox.observe(CHAT, { turns: [], inbox: [], jobs: [] });
    }, broken).not.toThrow();
  }
});

const createSaved = (kv: Kv, text: string) => {
  const probe = setup().start(kv);
  probe.setDraft(CHAT, 'x');
  for (const key of [...kv.data.keys()]) kv.data.set(key, text);
};

test('401 without pair:true, for example from a proxy, does not sign the phone out', async () => {
  let signedOut = 0;
  const w = world(() => ({ status: 401, text: '<html>login</html>' }));
  const outbox = createOutbox({ ports: w.ports, write: createWrite(w.ports, SERVER), link: () => 'live', onUnpaired: () => signedOut++ });
  await outbox.send(CHAT, 'hello', 'now');
  expect(signedOut).toBe(0);
});

test('the token never reaches the store, an item, or a log when a send fails', async () => {
  const logs = watchLogs();
  const seen: string[] = [];
  try {
    for (const reply of [() => { throw new Error(`Bearer ${TOKEN}`); }, () => ({ status: 500, text: TOKEN }), () => ({ status: 401, json: { pair: true } })] as (() => Reply)[]) {
      const w = world(reply);
      const outbox = createOutbox({ ports: w.ports, write: createWrite(w.ports, SERVER), link: () => 'live' });
      seen.push(JSON.stringify(await outbox.send(CHAT, 'hello', 'now').catch((error) => `${error} ${error.stack}`)), w.kv.dump());
    }
  } finally {
    logs.restore();
  }
  expect([...seen, ...logs.lines].join('\n')).not.toContain(TOKEN);
});
