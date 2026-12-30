import { describe, expect, test } from 'bun:test';
import type { Reply } from '../src/core/api';
import type { DashState, Link, OutboxItem, PlanDetail, PlanEvent, PlanSummary, Session } from '../src/core/contract';
import { ANSWER_HOLD_MS, MAX_ANSWER, QUEUE_HOLD_MS, answersMessage, continuePlan, createPlans, makePlanMessage, planRunOf, updatePlan, updatePlanMessage } from '../src/core/plans';

const ID = 'shop/offline';
const CHAT = 'claude-shop';

const ok = <T>(data: T): Reply<T> => ({ ok: true, status: 200, data });
const refused = (status: number, error: string): Reply<never> => ({ ok: false, failure: 'refused', status, error });
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const question = (id: string) => ({ id, q: `What about\n${id}?`, blocks: [], asked: null });
const planOf = (sessions: string[], ...waiting: string[]) => ({ id: ID, topic: 'offline', sessions, waiting: waiting.map(question) }) as unknown as PlanSummary;
const chat = (state = 'idle', mode = 'chat') => ({ name: CHAT, claude: { state, mode } }) as Session;

function world({ sessions = [] as Session[], link = 'live' as Link, kept = new Map<string, string>() } = {}) {
  const listeners = new Set<() => void>();
  const planListeners = new Set<(event: PlanEvent) => void>();
  const calls: string[] = [];
  const sent: string[] = [];
  const timers: (() => void)[] = [];
  let now = 0;
  const server = {
    plans: [planOf([CHAT], 'q1', 'q2')],
    wait: null as Promise<void> | null,
    answer: ok({ ok: true }) as Reply<{ ok: boolean }>,
    auto: ok({ ok: true }) as Reply<{ ok: boolean; told?: boolean }>,
    item: { state: 'sent', mode: 'now', error: null } as Pick<OutboxItem, 'state' | 'mode' | 'error'>,
    down: false,
    move: (id: string): Reply<{ ok: boolean; id: string }> => ok({ ok: true, id: `moved ${id}` }),
  };
  const reply = async <T>(call: string, answer: () => Reply<T>): Promise<Reply<T>> => {
    calls.push(call);
    await server.wait;
    return server.down ? { ok: false, failure: 'lost', status: null, error: 'No answer' } : answer();
  };
  const plans = createPlans({
    api: {
      plans: () => reply('plans', () => ok({ plans: server.plans })),
      plan: id => reply(`plan ${id}`, () => {
        const plan = server.plans.find(one => one.id === id);
        return plan ? ok(plan as PlanDetail) : refused(404, 'no such plan');
      }),
      planAnswer: (id, q, text) => reply(`answer ${id} ${q} ${text}`, () => server.answer),
      planAuto: (session, topic, on) => reply(`auto ${session} ${topic} ${on}`, () => server.auto),
      planArchive: id => reply(`archive ${id}`, () => server.move(id)),
      planRestore: id => reply(`restore ${id}`, () => server.move(id)),
    },
    connection: {
      link: () => link,
      sessions: () => sessions,
      subscribe(fn) {
        listeners.add(fn);
        return () => void listeners.delete(fn);
      },
      onPlan(fn) {
        planListeners.add(fn);
        return () => void planListeners.delete(fn);
      },
      retry: () => {},
    },
    ports: {
      kv: { get: key => kept.get(key) ?? null, set: (key, value) => void kept.set(key, value), remove: key => void kept.delete(key) },
      now: () => now,
      after(_, fn) {
        timers.push(fn);
        return () => {};
      },
    },
  });
  return {
    plans, calls, sent, server, kept,
    type(answers: Record<string, string>) {
      for (const [qid, text] of Object.entries(answers)) plans.setDraft(ID, qid, text);
    },
    send: (text = '') => plans.send(CHAT, text, async message => {
      sent.push(message);
      await server.wait;
      return { id: 'o1', session: CHAT, text: message, at: 0, ...server.item };
    }),
    async pass(ms: number) {
      now += ms;
      for (const fn of timers.splice(0)) fn();
      await settle();
    },
    open: () => plans.list()![0]!.waiting.map(one => one.id),
    setLink(next: Link) {
      link = next;
      for (const fn of [...listeners]) fn();
    },
    event(id = ID) {
      for (const fn of [...planListeners]) fn({ id, mtime: 1, removed: false });
    },
  };
}

function held() {
  let release = () => {};
  const wait = new Promise<void>(resolve => (release = resolve));
  return { wait, release };
}

describe('archiving', () => {
  test('puts a plan away, brings it back by its archived id, and loads the list after each', async () => {
    const w = world();
    await settle();
    w.calls.length = 0;
    w.server.plans = [];
    expect(await w.plans.archive(ID)).toEqual({ ok: true, id: `moved ${ID}` });
    await settle();
    expect(w.plans.list()).toEqual([]);
    w.server.plans = [planOf([CHAT])];
    expect(await w.plans.unarchive('shop/_archive/2026-12-30-offline')).toMatchObject({ ok: true });
    await settle();
    expect(w.plans.list()).toHaveLength(1);
    expect(w.calls).toEqual([`archive ${ID}`, 'plans', 'restore shop/_archive/2026-12-30-offline', 'plans']);
  });

  test('brings a plan back to the place it had, also after a restart, until the plan itself changes', async () => {
    const w = world();
    const at = (id: string, mtime: number) => ({ ...planOf([]), id, mtime });
    const ids = (plans = w.plans) => plans.list()!.map(plan => plan.id);
    w.server.plans = [at('a', 30), at('b', 20), at('c', 10)];
    await settle();
    w.server.move = () => ok({ ok: true, id: 'x/_archive/b' });
    w.server.plans = [at('a', 30), at('c', 10)];
    await w.plans.archive('b');
    expect(ids()).toEqual(['a', 'c']);
    w.server.plans = [at('b', 40), at('a', 30), at('c', 10)];
    await w.plans.unarchive('x/_archive/b');
    expect(ids()).toEqual(['a', 'b', 'c']);
    const next = world({ kept: w.kept });
    next.server.plans = w.server.plans;
    await settle();
    expect(ids(next.plans)).toEqual(['a', 'b', 'c']);
    w.server.plans = [at('b', 50), at('a', 30), at('c', 10)];
    w.event('b');
    await settle();
    expect(ids()).toEqual(['b', 'a', 'c']);
  });

  test('says why it did not work, keeps the plan, and asks nothing without a connection', async () => {
    const w = world();
    await settle();
    w.server.move = () => refused(409, 'the plan has errors');
    expect(await w.plans.archive(ID)).toEqual({ ok: false, error: 'the plan has errors' });
    await settle();
    expect(w.plans.list()).toHaveLength(1);
    w.calls.length = 0;
    w.setLink('stale');
    expect(await w.plans.archive(ID)).toMatchObject({ ok: false });
    expect(w.calls).toEqual([]);
  });
});

describe('loading', () => {
  test('waits for the line and loads once each time it comes back', async () => {
    const w = world({ link: 'connecting' });
    await settle();
    expect(w.calls).toEqual([]);
    expect(w.plans.list()).toBeNull();
    w.setLink('live');
    w.setLink('live');
    await settle();
    expect(w.calls).toEqual(['plans']);
    expect(w.plans.list()).toHaveLength(1);
    w.setLink('stale');
    w.setLink('live');
    await settle();
    expect(w.calls).toEqual(['plans', 'plans']);
  });

  test('several events at once ask one time', async () => {
    const w = world();
    await settle();
    w.calls.length = 0;
    for (let i = 0; i < 5; i++) w.event();
    await settle();
    expect(w.calls).toEqual(['plans']);
  });

  test('events during a request ask once more and the last answer wins', async () => {
    const w = world();
    await settle();
    w.calls.length = 0;
    const { wait, release } = held();
    w.server.wait = wait;
    w.event();
    await settle();
    w.event();
    w.event();
    await settle();
    expect(w.calls).toEqual(['plans']);
    w.server.wait = null;
    w.server.plans = [planOf([], 'q3')];
    release();
    await settle();
    expect(w.calls).toEqual(['plans', 'plans']);
    expect(w.open()).toEqual(['q3']);
  });

  test('the details are loaded only while the plan is open', async () => {
    const w = world();
    await settle();
    w.plans.open(ID);
    await settle();
    expect(w.plans.detail(ID)).toMatchObject({ id: ID });
    w.calls.length = 0;
    w.event();
    w.event('other/plan');
    await settle();
    expect(w.calls).toEqual(['plans', `plan ${ID}`]);
    w.plans.close(ID);
    w.calls.length = 0;
    w.event();
    await settle();
    expect(w.calls).toEqual(['plans']);
  });

  test('a failed load keeps the list and says why', async () => {
    const w = world();
    await settle();
    w.server.down = true;
    await w.plans.refresh();
    expect(w.plans.list()).toHaveLength(1);
    expect(w.plans.error()).toBe('No answer');
    w.server.down = false;
    await w.plans.refresh();
    expect(w.plans.error()).toBeNull();
  });

  test('a plan that is gone has no details any more', async () => {
    const w = world();
    w.plans.open(ID);
    await settle();
    w.server.plans = [];
    w.event();
    await settle();
    expect(w.plans.detail(ID)).toBeNull();
    expect(w.plans.error(ID)).toBe('no such plan');
  });

  test('an answer for the server before this one is dropped', async () => {
    const w = world();
    const { wait, release } = held();
    w.server.wait = wait;
    await settle();
    w.plans.clear();
    release();
    await settle();
    expect(w.plans.list()).toBeNull();
  });
});

describe('answering', () => {
  const both = [
    '> Plan offline, q1: What about q1?', 'Keep both',
    '> Plan offline, q2: What about q2?', 'No',
    'Record each answer above with plan answer <qN> "<that answer>" --plan <its plan>, then carry on with the plan.',
  ];

  test('nothing is sent until the message goes, then all answers go in it', async () => {
    const w = world({ sessions: [chat()] });
    await settle();
    w.type({ q1: '  Keep\nboth ', q2: 'No' });
    expect(w.plans.answered(ID)).toBe(2);
    expect(w.sent).toEqual([]);
    await w.send('  I am not sure, check them. ');
    expect(w.sent).toEqual([[...both, 'I am not sure, check them.'].join('\n\n')]);
    expect(w.open()).toEqual([]);
    expect(w.plans.answered(ID)).toBe(0);
    expect(w.plans.draft(ID, 'q1')).toBe('');
    expect(w.calls).toEqual(['plans']);
  });

  test('the answers go without a word of mine too', async () => {
    const w = world();
    await settle();
    w.type({ q1: 'Keep both', q2: 'No' });
    await w.send();
    expect(w.sent).toEqual([both.join('\n\n')]);
    expect(answersMessage('offline', [], ' Hi ')).toEndWith('\n\nHi');
  });

  test('only what is answered goes, the rest stays open', async () => {
    const w = world();
    await settle();
    w.type({ q1: 'x'.repeat(MAX_ANSWER + 1), q2: 'No' });
    expect(w.plans.answered(ID)).toBe(1);
    await w.send();
    expect(w.sent[0]).not.toContain('q1');
    expect(w.open()).toEqual(['q1']);
    expect(w.plans.draft(ID, 'q1')).toHaveLength(MAX_ANSWER + 1);
  });

  test('a message without answers, for another chat or with a command stays as it is', async () => {
    const w = world();
    await settle();
    await w.send('Hi');
    w.type({ q1: 'Yes' });
    await w.send('/compact');
    await w.send('!ls');
    await w.plans.send('claude-other', 'Hello', async message => {
      w.sent.push(message);
      return { id: 'o2', session: 'claude-other', text: message, mode: 'now', state: 'sent', at: 0, error: null };
    });
    expect(w.sent).toEqual(['Hi', '/compact', '!ls', 'Hello']);
    expect(w.plans.answered(ID)).toBe(1);
  });

  test('a second message while the first is on its way does not carry the answers again', async () => {
    const w = world();
    w.plans.open(ID);
    await settle();
    w.type({ q1: 'Yes' });
    const { wait, release } = held();
    w.server.wait = wait;
    const taps = [w.send(), w.send('Hi')];
    expect(w.open()).toEqual(['q2']);
    expect(w.plans.detail(ID)!.waiting.map(one => one.id)).toEqual(['q2']);
    release();
    await Promise.all(taps);
    expect(w.sent).toHaveLength(2);
    expect(w.sent[1]).toBe('Hi');
    await w.plans.refresh();
    expect(w.open()).toEqual(['q2']);
  });

  test.each([['refused', false], ['broken', true]])('a %s message brings every answer back', async (_, throws) => {
    const w = world();
    await settle();
    w.type({ q1: 'Yes', q2: 'No' });
    if (throws) w.server.wait = Promise.reject(new Error('gone'));
    else w.server.item = { state: 'failed', mode: 'now', error: 'busy' };
    await w.send().catch(() => {});
    expect(w.open()).toEqual(['q1', 'q2']);
    expect(w.plans.answered(ID)).toBe(2);
    expect(w.plans.draft(ID, 'q2')).toBe('No');
  });

  test('an unconfirmed answer keeps the text and the question comes back if the server still asks', async () => {
    const w = world();
    await settle();
    w.type({ q1: 'Yes' });
    w.server.item = { state: 'unconfirmed', mode: 'now', error: 'Not confirmed' };
    await w.send();
    await w.plans.refresh();
    expect(w.open()).toEqual(['q2']);
    await w.pass(ANSWER_HOLD_MS);
    expect(w.open()).toEqual(['q1', 'q2']);
    expect(w.plans.draft(ID, 'q1')).toBe('Yes');
    expect(w.plans.failure(ID, 'q1')).toStartWith('Not confirmed');
  });

  test('an unconfirmed answer that was recorded is cleared away', async () => {
    const w = world();
    await settle();
    w.type({ q1: 'Yes' });
    w.server.item = { state: 'unconfirmed', mode: 'now', error: 'Not confirmed' };
    await w.send();
    w.server.plans = [planOf([CHAT], 'q2')];
    await w.plans.refresh();
    expect(w.plans.draft(ID, 'q1')).toBe('');
    expect(w.plans.failure(ID, 'q1')).toBeNull();
  });

  test('a sent answer that the plan never records comes back and says so', async () => {
    const w = world();
    await settle();
    w.type({ q1: 'Yes' });
    await w.send();
    await w.pass(ANSWER_HOLD_MS);
    expect(w.open()).toEqual(['q1', 'q2']);
    expect(w.plans.failure(ID, 'q1')).toStartWith('Sent, but');
  });

  test('answers in a queued message have longer', async () => {
    const w = world();
    await settle();
    w.type({ q1: 'Yes' });
    w.server.item = { state: 'sent', mode: 'queue', error: null };
    await w.send();
    await w.pass(ANSWER_HOLD_MS);
    expect(w.open()).toEqual(['q2']);
    await w.plans.refresh();
    await w.pass(QUEUE_HOLD_MS);
    await w.plans.refresh();
    expect(w.open()).toEqual(['q1', 'q2']);
  });

  test('a question that was recorded and is asked again is shown', async () => {
    const w = world();
    await settle();
    w.type({ q1: 'Yes' });
    await w.send();
    w.server.plans = [planOf([CHAT], 'q2')];
    await w.plans.refresh();
    w.server.plans = [planOf([CHAT], 'q1', 'q2')];
    await w.plans.refresh();
    expect(w.open()).toEqual(['q1', 'q2']);
    expect(w.plans.failure(ID, 'q1')).toBeNull();
  });

  test('the answers survive a restart until their question is gone', async () => {
    const kept = new Map<string, string>();
    const w = world({ kept });
    await settle();
    w.type({ q1: 'Yes', q2: 'No' });
    const again = world({ kept });
    expect(again.plans.draft(ID, 'q1')).toBe('Yes');
    await settle();
    expect(again.plans.answered(ID)).toBe(2);
    again.server.plans = [planOf([CHAT], 'q2')];
    await again.plans.refresh();
    expect(world({ kept }).plans.draft(ID, 'q1')).toBe('');
    again.plans.discard(ID);
    expect(again.plans.answered(ID)).toBe(0);
    expect(kept.size).toBe(0);
  });

  test.each([
    ['no chat', [], null],
    ['an ended chat', [chat('ended')], null],
    ['a terminal', [chat('idle', 'terminal')], null],
    ['a chat', [chat()], CHAT],
  ])('knows where the answers go with %s', async (_, sessions, name) => {
    const w = world({ sessions });
    await settle();
    expect(w.plans.chatOf(ID)).toBe(name);
  });

  test('without a chat every answer is recorded on the server', async () => {
    const w = world();
    await settle();
    w.type({ q1: 'Yes', q2: 'No' });
    expect(await w.plans.save(ID)).toEqual({ ok: true });
    expect(w.calls).toEqual(['plans', `answer ${ID} q1 Yes`, `answer ${ID} q2 No`]);
    expect(w.open()).toEqual([]);
  });

  test('an answer the server refuses stays, says why and can be saved again', async () => {
    const w = world();
    await settle();
    w.type({ q1: 'Yes' });
    w.server.answer = refused(409, 'the plan is being written');
    expect(await w.plans.save(ID)).toEqual({ ok: false, error: 'the plan is being written' });
    expect(w.open()).toEqual(['q1', 'q2']);
    expect(w.plans.draft(ID, 'q1')).toBe('Yes');
    expect(w.plans.failure(ID, 'q1')).toBe('the plan is being written');
    w.server.answer = ok({ ok: true });
    expect(await w.plans.save(ID)).toEqual({ ok: true });
    expect(w.open()).toEqual(['q2']);
    expect(w.plans.failure(ID, 'q1')).toBeNull();
  });

  test('is checked before anything is saved', async () => {
    const w = world();
    await settle();
    w.type({ q1: ' \n ' });
    expect(await w.plans.save(ID)).toMatchObject({ ok: false });
    w.type({ q1: 'Yes' });
    w.setLink('offline');
    expect(await w.plans.save(ID)).toMatchObject({ ok: false });
    expect(w.calls).toEqual(['plans']);
    expect(w.open()).toEqual(['q1', 'q2']);
  });
});

test('a new plan asks for a go, and carries the note on one line', () => {
  expect(makePlanMessage(' \n ')).toEndWith('wait for my go before starting work.');
  expect(makePlanMessage('Offline\n cart ')).toEndWith('before starting work. Note: Offline cart');
});

describe('a plan that runs by itself', () => {
  const plan = { ...planOf([CHAT]), complete: false, finished: false, total: 5, done: 2, now: { id: 'T3' } } as unknown as PlanSummary;
  const stateOf = (claude: object) => ({ claude }) as unknown as DashState;

  test('is turned on and off for its chat, and says when Claude could not be told', async () => {
    const w = world({ sessions: [chat()] });
    await settle();
    expect(await w.plans.auto(CHAT, 'offline', true)).toEqual({ ok: true, note: null });
    w.server.auto = ok({ ok: true, told: false });
    expect(await w.plans.auto(CHAT, 'offline', false)).toEqual({ ok: true, note: expect.stringContaining('could not be told') });
    w.server.auto = refused(404, 'this chat has no such plan');
    expect(await w.plans.auto(CHAT, 'offline', true)).toEqual({ ok: false, error: 'this chat has no such plan' });
    expect(w.calls.filter(call => call.startsWith('auto'))).toEqual(['auto claude-shop offline true', 'auto claude-shop offline false', 'auto claude-shop offline true']);
  });

  test('is not asked for without a connection', async () => {
    const w = world({ link: 'offline' as Link });
    expect((await w.plans.auto(CHAT, 'offline', true)).ok).toBe(false);
    expect(w.calls.some(call => call.startsWith('auto'))).toBe(false);
  });

  test('is read from the state of the dashboard', () => {
    expect(planRunOf(stateOf({ planAuto: { [CHAT]: { topic: 'offline', tries: 0 } } }), [chat('working')], plan, CHAT)).toMatchObject({ on: true, possible: true, clearing: false, text: 'Working on T3 · 3 steps left' });
    expect(planRunOf(stateOf({ planAuto: { [CHAT]: { topic: 'offline', tries: 5 } } }), [chat()], plan, CHAT)).toMatchObject({ on: true, stuck: true });
    expect(planRunOf(stateOf({ schedule: [{ session: CHAT, prompts: ['/clear', 'x'], state: 'waiting' }] }), [chat('working')], plan, CHAT)).toMatchObject({ on: false, auto: null, clearing: true });
    expect(planRunOf(stateOf({}), [], plan, CHAT)).toMatchObject({ on: false, possible: false });
    expect(planRunOf(null, [chat()], plan, CHAT).auto).toBeNull();
  });

  test('clear and continue is one job that waits until Claude is free', async () => {
    const jobs: unknown[] = [];
    const write = async (path: string, body: unknown) => { jobs.push([path, body]); return { kind: 'ok' as const, reply: { ok: true } }; };
    expect(await continuePlan(write, 'live', CHAT, 'offline', 'id-1')).toEqual({ ok: true });
    expect((await continuePlan(write, 'offline' as Link, CHAT, 'offline', 'id-2')).ok).toBe(false);
    expect(jobs).toEqual([['schedule', { session: CHAT, prompts: ['/clear', 'Continue the plan offline: run plan use offline, then plan show, and carry on with it.'], whenFree: true, msgId: 'id-1' }]]);
  });

  test('the chat that the plan was opened from comes before the first one', async () => {
    const other = { ...chat(), name: 'claude-shop-2' } as Session;
    const w = world({ sessions: [chat(), other] });
    w.server.plans = [planOf([CHAT, 'claude-shop-2', 'claude-gone'])];
    await settle();
    expect(w.plans.chatOf(ID)).toBe(CHAT);
    expect(w.plans.chatOf(ID, 'claude-shop-2')).toBe('claude-shop-2');
    expect(w.plans.chatOf(ID, 'claude-gone')).toBe(CHAT);
  });

  test('a change of the plan that fails leaves only what was in the box', async () => {
    const text = updatePlanMessage('offline', 'Add a test');
    const box = (state: OutboxItem['state'], after: string) => {
      let draft = after;
      return { draft: () => draft, setDraft: (_: string, value: string) => { draft = value; }, send: async () => ({ state, text, error: state === 'failed' ? 'No room' : null }) as OutboxItem };
    };
    const typed = box('failed', `${text}\nMy own words`);
    expect(await updatePlan(typed, CHAT, 'offline', 'Add a test', 'now')).toEqual({ ok: false, error: 'No room' });
    expect(typed.draft()).toBe('My own words');
    const empty = box('failed', text);
    await updatePlan(empty, CHAT, 'offline', 'Add a test', 'now');
    expect(empty.draft()).toBe('');
    const unsure = await updatePlan(box('unconfirmed', ''), CHAT, 'offline', 'Add a test', 'now');
    expect(unsure).toMatchObject({ ok: true, note: expect.stringContaining('Not confirmed') });
    expect(await updatePlan(box('sent', ''), CHAT, 'offline', 'Add a test', 'now')).toEqual({ ok: true, note: null });
  });

  test('a change of the plan carries the note on one line', () => {
    expect(updatePlanMessage('offline', ' Add\n a test ')).toEndWith(' Note: Add a test');
    expect(updatePlanMessage('offline', ' ')).not.toContain('Note:');
  });
});
