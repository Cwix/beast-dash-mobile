import { expect, test } from 'bun:test';
import { chatOf, createPush, parsePush, type PushStatus } from '../../src/core/push';
import { Clock, Kv, PhaseSwitch, TOKEN, rng, seeds, settle, watchLogs } from './kit';

const ON: PushStatus = { state: 'on', message: '' };
const OFF: PushStatus = { state: 'off', message: '' };
const DAY = 86_400_000;

const setup = (kv = new Kv()) => {
  const clock = new Clock();
  const phase = new PhaseSwitch();
  const calls: string[] = [];
  const opened: (string | null)[] = [];
  const waiting: string[] = [];
  const taps = new Set<() => void>();
  const phone = {
    on: false,
    active: undefined as string | undefined,
    register: async (): Promise<PushStatus> => { phone.on = true; return ON; },
    unregister: async (): Promise<PushStatus> => { phone.on = false; return OFF; },
  };
  const push = createPush({
    native: {
      register: () => { calls.push('register'); return phone.register(); },
      unregister: () => { calls.push('unregister'); return phone.unregister(); },
      takeOpened: () => waiting.shift(),
      onOpened: (fn) => { taps.add(fn); return () => { taps.delete(fn); }; },
      setActiveChat: (session) => { phone.active = session; },
      clear: () => {},
    },
    kv, phase, now: clock.now, open: (session) => { opened.push(session); },
  });
  const tap = (payload: unknown) => {
    waiting.push(typeof payload === 'string' ? payload : JSON.stringify(payload));
    for (const fn of taps) fn();
  };
  return { clock, phase, calls, opened, phone, push, tap, kv };
};

test('no payload throws, and only a plain chat name is ever opened', () => {
  const junk = [null, 5, -1, 1.5, 1e999, true, '', 'x', '/', '/?', '/?term=', '/?term=%', '/?term=%E0%A4%A', '/?term=a%2Fb', '/?term=claude-a', 'https://evil.example/?term=claude-a', '//evil?term=claude-a',
    '../x', 'a/b', 'a\u0000b', 'claude-a\n', 'x'.repeat(65), 'x'.repeat(100_000), '__proto__', 'constructor', {}, [], ['claude-a'], { rid: 'r' }, { rid: 'r', question: 'q', options: [1, 'a', null] }];
  const fields = ['title', 'body', 'url', 'tag', 'session', 'since', 'kind', 'plan', 'ask', '__proto__', 'constructor', 'toString'];
  for (const seed of seeds(3000)) {
    const r = rng(seed);
    const pairs = fields.filter(() => r.chance(0.6)).map((name) => `${JSON.stringify(name)}:${JSON.stringify(r.pick(junk)) ?? 'null'}`);
    const json = `{${pairs.join(',')}}`;
    const sent = r.chance(0.2) ? json.slice(0, r.int(json.length)) : json;
    const push = parsePush(sent);
    const session = chatOf(push);
    if (session !== null) expect(session).toMatch(/^[\w.-]{1,64}$(?!\n)/);
    if (push?.since !== undefined) expect(Number.isSafeInteger(push.since)).toBe(true);
    if (push?.ask) expect(push.ask.options.every((option) => typeof option === 'string')).toBe(true);
  }
  for (const json of ['', 'null', '[]', '5', '"x"', '{', '[{"session":"claude-a"}]']) expect(chatOf(parsePush(json))).toBeNull();
  expect(({} as Record<string, unknown>).session).toBeUndefined();
});

test('a push tapped before the app is ready opens once, when it is ready', () => {
  const s = setup();
  s.tap({ session: 'claude-a' });
  const stop = s.push.start();
  expect(s.opened).toEqual([]);
  s.push.setReady(true);
  s.phase.set('background');
  s.phase.set('active');
  expect(s.opened).toEqual(['claude-a']);
  s.tap({ session: 'claude-b' });
  expect(s.opened).toEqual(['claude-a', 'claude-b']);
  stop();
  expect(s.phone.active).toBeUndefined();
});

test('the last press wins: on, off and disconnect in any order, slow and failing', async () => {
  const problems: string[] = [];
  for (const seed of seeds(300)) {
    const r = rng(seed);
    const s = setup();
    const slow = (on: boolean) => async (): Promise<PushStatus> => {
      const wait = r.int(3000);
      await new Promise<void>((done) => void s.clock.after(wait, done));
      s.phone.on = on;
      return on ? ON : OFF;
    };
    s.phone.register = slow(true);
    s.phone.unregister = slow(false);
    s.push.start();
    s.push.setReady(true);
    let last = '';
    const steps: string[] = [];
    for (let i = 0; i < 12; i++) {
      const action = r.pick(['on', 'off', 'forget', 'chat', 'sleep', 'time', 'time'] as const);
      steps.push(action);
      if (action === 'on') { last = 'on'; void s.push.enable(); }
      if (action === 'off') { last = 'off'; void s.push.disable(); }
      if (action === 'forget') { last = 'off'; void s.push.forget(); s.push.setReady(false); s.push.showChat(null); s.push.setReady(true); }
      if (action === 'chat' && last !== '') s.push.showChat(s.kv.get('push.wanted') === null ? null : 'claude-a');
      if (action === 'sleep') { s.phase.set('background'); s.phase.set('active'); }
      if (action === 'time') await s.clock.advance(r.int(2000));
    }
    await s.clock.advance(60_000);
    if (last && s.phone.on !== (last === 'on')) problems.push(`seed ${seed}: ${steps}`);
    if (last && s.push.status().state !== last) problems.push(`seed ${seed}: status ${s.push.status().state}, wanted ${last}`);
  }
  expect(problems.slice(0, 3)).toEqual([]);
}, 60000);

test('a native call that throws, now or later, ends as failed and shows no token', async () => {
  const logs = watchLogs();
  try {
    for (const fail of [() => { throw new Error(`Bearer ${TOKEN}`); }, () => Promise.reject(new Error(`Bearer ${TOKEN}`))]) {
      const s = setup();
      s.phone.register = fail;
      s.push.start();
      s.push.setReady(true);
      const status = await s.push.enable();
      expect(status.state).toBe('failed');
      expect(JSON.stringify(status) + s.kv.dump() + logs.lines.join()).not.toContain(TOKEN);
      s.phone.register = async () => ON;
      await s.clock.advance(60_000);
      s.phase.set('active');
      await settle();
      expect(s.push.status().state).toBe('on');
    }
  } finally {
    logs.restore();
  }
});

test('Off works while a registration never answers', async () => {
  const s = setup();
  s.phone.register = () => new Promise(() => {});
  s.push.start();
  s.push.setReady(true);
  void s.push.enable();
  await settle();
  void s.push.disable();
  await s.clock.advance(300_000);
  expect(s.calls).toEqual(['register', 'unregister']);
});

test('allowed in the system settings after a "no": registered when the user comes back', async () => {
  const s = setup();
  s.phone.register = async () => ({ state: 'denied', message: 'Off in Settings' });
  s.push.start();
  s.push.setReady(true);
  s.push.showChat('claude-a');
  await settle();
  expect(s.push.status().state).toBe('denied');
  s.phone.register = async () => ON;
  s.phase.set('background');
  await s.clock.advance(90_000);
  s.phase.set('active');
  await settle();
  expect(s.push.status().state).toBe('on');
});

test('a phone clock that was a week ahead does not stop the renewal for a week', async () => {
  const s = setup();
  s.push.start();
  s.clock.jump(7 * DAY);
  s.push.setReady(true);
  s.push.showChat('claude-a');
  await settle();
  s.clock.jump(-7 * DAY);
  for (let i = 0; i < 4; i++) {
    s.phase.set('background');
    await s.clock.advance(DAY / 2);
    s.phase.set('active');
    await settle();
  }
  expect(s.calls.length).toBeGreaterThan(1);
});
