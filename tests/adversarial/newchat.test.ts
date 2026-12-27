import { expect, test } from 'bun:test';
import { createApi } from '../../src/core/api';
import type { Project } from '../../src/core/contract';
import { createNewChat, dashboardUrl, disconnect, trackedKv } from '../../src/core/newchat';
import { Kv, SERVER, TOKEN, rng, seeds, settle, watchLogs, world, type Reply } from './kit';

const project = { id: 'p-1', name: 'one', path: '/dev/one' } as Project;

const setup = (handler: (text: string | undefined) => Reply | Promise<Reply>, kv = new Kv()) => {
  const started: (string | undefined)[] = [];
  const kept: [string, string][] = [];
  let signedOut = 0;
  const w = world((req) => {
    const { text } = JSON.parse(String(req.body)) as { text?: string };
    return handler(text);
  }, { kv });
  const chat = createNewChat({ kv, api: createApi(w.ports, SERVER), link: () => 'live', keep: (name, text) => kept.push([name, text]), onUnpaired: () => signedOut++ });
  return { ...w, chat, started, kept, signedOut: () => signedOut };
};

test('new chat under every failure: the text is started, kept, or offered as not confirmed', async () => {
  const fates = ['ok', 'unsent', 'lost-before', 'lost-after', 'hang-after', '500-after', 'refused', 'cut-after', '401'] as const;
  for (const seed of seeds(200)) {
    const r = rng(seed);
    const got: string[] = [];
    let fate: (typeof fates)[number] = 'ok';
    const s = setup((text) => {
      if (fate === 'lost-before') throw new Error('reset');
      if (fate === 'refused') return { status: 409, json: { ok: false, error: 'no' } };
      if (fate === '401') return { status: 401, json: { error: 'x', pair: true } };
      if (fate === 'unsent') return { json: { ok: true, name: 'claude-n', sent: false } };
      got.push(text!);
      if (fate === 'lost-after') throw new Error('reset');
      if (fate === 'hang-after') return new Promise<Reply>(() => {});
      if (fate === '500-after') return { status: 500, text: '' };
      if (fate === 'cut-after') return { text: '{"ok":tr' };
      return { json: { ok: true, name: 'claude-n', sent: true } };
    });
    for (let i = 0; i < 4; i++) {
      fate = r.pick(fates);
      const text = `task ${i}`;
      s.chat.setDraft(text);
      const both = Promise.all([s.chat.create(project, 'personal'), s.chat.create(project, 'personal')]);
      const typed = r.chance(0.3) ? `${text} and more` : null;
      if (typed) s.chat.setDraft(typed);
      await settle();
      await s.clock.advance(60_000);
      const [result] = await both;
      const where = `seed ${seed} step ${i} ${fate}`;
      const arrived = got.filter((one) => one === text).length;
      expect(arrived, where).toBeLessThanOrEqual(1);
      if (typed) expect(s.chat.draft(), where).toBe(typed);
      else if (fate === 'ok') expect(s.chat.draft(), where).toBe('');
      else if (fate === 'unsent') expect(s.kept.at(-1), where).toEqual(['claude-n', text]);
      else expect(s.chat.draft(), where).toBe(text);
      if (!typed) expect(s.chat.unconfirmed(), where).toBe(!result.ok && result.reason === 'unconfirmed');
    }
  }
}, 20000);

test('killed at any write while a chat is created, the text is not lost and is marked when it may have started', async () => {
  for (let kill = 1; kill <= 6; kill++) {
    const kv = new Kv();
    let got = 0;
    const s = setup(() => { got++; return { json: { ok: true, name: 'claude-n', sent: true } }; }, kv);
    s.chat.setDraft('build it');
    let disk: Kv | null = null;
    let gotThen = 0;
    kv.writes = 0;
    kv.beforeWrite = (n) => { if (n === kill) { disk = kv.copy(); gotThen = got; } };
    await s.chat.create(project, 'personal');
    if (!disk) continue;
    const next = setup(() => ({ json: {} }), disk).chat;
    expect(next.draft(), `write ${kill}`).toBe('build it');
    if (gotThen) expect(next.unconfirmed(), `write ${kill}`).toBe(true);
  }
});

test('an empty new chat whose answer is lost is marked as maybe started', async () => {
  const s = setup(() => { throw new Error('reset'); });
  const result = await s.chat.create(project, 'personal');
  expect(result.ok ? '' : result.reason).toBe('unconfirmed');
  expect(s.chat.unconfirmed()).toBe(true);
});

test('broken saved values do not stop the new chat screen', () => {
  for (const broken of ['{', '5', '[]', 'null', '{"text":5}', '[1,null]']) {
    const kv = new Kv();
    for (const key of ['newchat', 'newchat.recent', 'kv.keys']) kv.data.set(key, broken);
    const s = setup(() => ({ json: {} }), kv);
    expect(() => { s.chat.draft(); s.chat.recent(); s.chat.unconfirmed(); trackedKv(kv).set('a', 'b'); }, broken).not.toThrow();
  }
});

test('Disconnect leaves nothing behind, whatever push and the server do and whenever the app dies', async () => {
  const works: (() => Promise<unknown>)[] = [async () => {}, async () => { throw new Error('x'); }, () => new Promise(() => {}), () => { throw new Error('native module missing'); }];
  for (const [i, work] of works.entries()) {
    const w = world(() => ({ json: {} }));
    const kv = trackedKv(w.kv);
    kv.set('outbox.claude-one', 'private text');
    kv.set('cache.claude-one', 'private page');
    let stopped = false;
    const done = disconnect({ ...w.ports, kv }, { stop: () => { stopped = true; } }, work, work).catch(() => {});
    await w.clock.advance(10_000);
    await done;
    kv.set('late.write', 'private late');
    expect({ stopped, token: w.secrets.value, left: w.kv.dump() }, `push ${i}`).toEqual({ stopped: true, token: null, left: '[]' });
  }
});

test('killed between any two writes, a tracked key is still found by the next Disconnect', () => {
  for (let kill = 1; kill <= 6; kill++) {
    const kv = new Kv();
    let disk: Kv | null = null;
    kv.beforeWrite = (n) => { if (n === kill) disk = kv.copy(); };
    const tracked = trackedKv(kv);
    tracked.set('a', '1');
    tracked.set('b', '2');
    tracked.remove('a');
    if (!disk) continue;
    trackedKv(disk).wipe();
    expect((disk as Kv).dump(), `write ${kill}`).toBe('[]');
  }
});

test('the token is not in a browser link, a result, or a log', async () => {
  const logs = watchLogs();
  const seen = [dashboardUrl(SERVER, 'claude-one'), dashboardUrl(SERVER)];
  try {
    const s = setup(() => { throw new Error('connection reset'); });
    s.chat.setDraft('hello');
    seen.push(JSON.stringify(await s.chat.create(null, 'personal')), s.kv.dump());
    await settle();
  } finally {
    logs.restore();
  }
  expect([...seen, ...logs.lines].join('\n')).not.toContain(TOKEN);
});
