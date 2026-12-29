import { expect, test } from 'bun:test';
import { ANSWER_MAX, answersOf, commandOf, createAsks, piecesOf } from '../../src/core/ask';
import type { Link, PendingAsk } from '../../src/core/contract';
import { createWrite } from '../../src/core/outbox';
import { SERVER, TOKEN, rng, seeds, settle, watchLogs, world, type Reply } from './kit';

const CHAT = 'claude-one';
const permission = (rid: string, what: string): PendingAsk => ({ kind: 'permission', rid, at: 1, what, tool: 'Bash', title: 'Claude wants to use Bash', input: { command: what }, says: null, reason: null, waits: null });

const setup = (handler: () => Reply | Promise<Reply> = () => ({ json: { ok: true } })) => {
  const w = world(handler);
  const at = { link: 'live' as Link, signedOut: 0 };
  const asks = createAsks({ ports: w.ports, write: createWrite(w.ports, SERVER), link: () => at.link, onUnpaired: () => at.signedOut++ });
  return { ...w, asks, at };
};

test('random taps while requests come, change and go: only the shown request is answered, and never twice', async () => {
  for (const seed of seeds(150)) {
    const r = rng(seed);
    const server = new Map<string, string>();
    const answered: string[] = [];
    const wrong: string[] = [];
    const shown = new Map<string, { what: string; since: number }>();
    const w = world(async (req) => {
      const body = JSON.parse(String(req.body)) as { rid: string };
      const fate = r.pick(['ok', 'ok', 'lost', 'hang', '500'] as const);
      if (fate === 'lost') throw new Error('reset');
      if (fate === 'hang') return new Promise<Reply>(() => {});
      if (fate === '500') return { status: 500, text: '' };
      if (!server.has(body.rid)) return { status: 409, json: { ok: false, error: 'no such request' } };
      server.delete(body.rid);
      answered.push(body.rid);
      return { json: { ok: true } };
    });
    let link: Link = 'live';
    const asks = createAsks({ ports: w.ports, write: createWrite(w.ports, SERVER), link: () => link });
    let count = 0;
    const show = () => {
      const now = [...server].map(([rid, what]) => permission(rid, what));
      for (const rid of shown.keys()) if (!server.has(rid)) shown.delete(rid);
      for (const [rid, what] of server) if (shown.get(rid)?.what !== what) shown.set(rid, { what, since: w.clock.now() });
      asks.set(CHAT, now);
    };
    for (let i = 0; i < 40; i++) {
      const act = r.pick(['new', 'change', 'gone', 'show', 'show', 'tap', 'tap', 'tap', 'wait', 'link'] as const);
      if (act === 'new') server.set(`r-${++count}`, `command ${count}`);
      if (act === 'change' && server.size) server.set(r.pick([...server.keys()]), `other ${++count}`);
      if (act === 'gone' && server.size) server.delete(r.pick([...server.keys()]));
      if (act === 'show') show();
      if (act === 'wait') await w.clock.advance(r.pick([50, 399, 400, 21_000]));
      if (act === 'link') link = r.pick(['live', 'live', 'stale', 'offline', 'connecting'] as const);
      if (act === 'tap') {
        const rid = `r-${1 + r.int(count + 1)}`;
        const card = shown.get(rid);
        const allowed = !!card && link === 'live' && w.clock.now() - card.since >= 400;
        const before = w.net.posts().length;
        const enabled = asks.enabled(CHAT, rid);
        void asks.answer(CHAT, rid, r.pick(['allow', 'deny'] as const));
        await settle(3);
        const sent = w.net.posts().length > before;
        if (sent && !allowed) wrong.push(`${rid} sent although not allowed`);
        if (sent && !enabled) wrong.push(`${rid} sent although shown as off`);
      }
    }
    expect(wrong, `seed ${seed}`).toEqual([]);
    expect(new Set(answered).size, `seed ${seed}`).toBe(answered.length);
  }
}, 30000);

test('two fast taps send one answer', async () => {
  const s = setup();
  s.asks.set(CHAT, [permission('r-1', 'ls')]);
  await s.clock.advance(500);
  await Promise.all([s.asks.answer(CHAT, 'r-1', 'allow'), s.asks.answer(CHAT, 'r-1', 'deny')]);
  expect(s.net.posts()).toHaveLength(1);
});

test('the request changes while its answer is on the way: the old outcome does not mark the new one', async () => {
  let answer: (reply: Reply) => void = () => {};
  const s = setup(() => new Promise<Reply>((resolve) => { answer = resolve; }));
  s.asks.set(CHAT, [permission('r-1', 'ls')]);
  await s.clock.advance(500);
  const first = s.asks.answer(CHAT, 'r-1', 'allow');
  await settle();
  s.asks.set(CHAT, [permission('r-1', 'rm -rf build')]);
  expect((await s.asks.answer(CHAT, 'r-1', 'allow')).ok).toBe(false);
  answer({ json: { ok: true } });
  expect((await first).ok).toBe(true);
  expect(s.net.posts()).toHaveLength(1);
});

test('a clock set back does not lock a request that has been on the screen for long', async () => {
  const s = setup();
  s.asks.set(CHAT, [permission('r-1', 'ls')]);
  await s.clock.advance(5000);
  s.clock.jump(-3_600_000);
  expect((await s.asks.answer(CHAT, 'r-1', 'allow')).ok).toBe(true);
});

test('a 401 without pair:true does not sign the phone out from an answer', async () => {
  const s = setup(() => ({ status: 401, text: '<html>login</html>' }));
  s.asks.set(CHAT, [permission('r-1', 'ls')]);
  await s.clock.advance(500);
  await s.asks.answer(CHAT, 'r-1', 'allow');
  expect(s.at.signedOut).toBe(0);
});

test('a refresh that only changes the order of keys or drops the answer draft does not lose what was typed', () => {
  const s = setup();
  const ask = permission('r-1', 'ls');
  s.asks.set(CHAT, [ask]);
  s.asks.setDraft(CHAT, 'r-1', { picks: [], note: 'half a note' });
  s.asks.set(CHAT, [permission('r-2', 'pwd'), { ...ask }]);
  expect(s.asks.draft(CHAT, 'r-1').note).toBe('half a note');
});

test('questions with hostile names keep every answer', () => {
  for (const name of ['__proto__', 'constructor', 'toString', '']) {
    const question = { question: name, header: '', multiSelect: false, options: [{ label: '__proto__' }, { label: 'b' }] };
    const answers = answersOf([question], [{ picked: ['__proto__'], other: '' }]);
    expect(JSON.parse(JSON.stringify(answers))[name], name).toBe('__proto__');
  }
});

test('the command on the card hides nothing: every hostile character is written out and every piece adds up', () => {
  const hidden = ['\u202e', '\u200b', '\0', '\x1b', '\r', '\u2066', '\u3164', '\u{e0041}'];
  for (const seed of seeds(100)) {
    const r = rng(seed);
    const parts = Array.from({ length: 1 + r.int(400) }, () => r.pick([...hidden, 'rm -rf ', 'a', '\n', ' ', '😀', 'x'.repeat(300)]));
    const text = commandOf('Bash', { command: `ls ${parts.join('')} END` });
    expect(text.endsWith(' END')).toBe(true);
    for (const char of hidden) expect(text.includes(char), JSON.stringify(char)).toBe(false);
    expect(piecesOf(text).join('').replace(/\n/g, '')).toBe(text.replace(/\n/g, ''));
  }
  for (const tool of ['Write', 'Edit', 'Bash', 'mcp__x__y', '']) {
    for (const input of [{}, { file_path: 5 }, { changes: [null, 5, {}] }, { command: { a: 1 } }] as Record<string, unknown>[]) expect(() => commandOf(tool, input)).not.toThrow();
  }
});

test('a 200 KB command is ready at once', () => {
  const started = performance.now();
  for (const text of ['\n'.repeat(200_000), ' \n'.repeat(100_000), 'a'.repeat(200_000), ' '.repeat(200_000), `\n${' '.repeat(200_000)}x`]) piecesOf(commandOf('Bash', { command: `a${text}` }));
  expect(performance.now() - started).toBeLessThan(1500);
});

test('too long an answer is refused on the phone and nothing is sent', async () => {
  const s = setup();
  s.asks.set(CHAT, [permission('r-1', 'ls')]);
  await s.clock.advance(500);
  expect((await s.asks.answer(CHAT, 'r-1', 'deny', undefined, 'x'.repeat(ANSWER_MAX + 1))).ok).toBe(false);
  expect(s.net.posts()).toHaveLength(0);
});

test('the token is in no result and no log of an answer', async () => {
  const logs = watchLogs();
  const seen: string[] = [];
  try {
    for (const reply of [() => { throw new Error(`Bearer ${TOKEN}`); }, () => ({ status: 500, text: TOKEN })] as (() => Reply)[]) {
      const s = setup(reply);
      s.asks.set(CHAT, [permission('r-1', 'ls')]);
      await s.clock.advance(500);
      seen.push(JSON.stringify(await s.asks.answer(CHAT, 'r-1', 'allow').catch((error) => String(error.stack))));
    }
  } finally {
    logs.restore();
  }
  expect([...seen, ...logs.lines].join('\n')).not.toContain(TOKEN);
});
