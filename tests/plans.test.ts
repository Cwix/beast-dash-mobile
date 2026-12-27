import { describe, expect, test } from 'bun:test';
import type { Reply } from '../src/core/api';
import type { Link, OutboxItem, PlanDetail, PlanEvent, PlanSummary, Session } from '../src/core/contract';
import { ANSWER_HOLD_MS, MAX_ANSWER, answerMessage, createPlans } from '../src/core/plans';

const ID = 'shop/offline';
const CHAT = 'claude-shop';

const ok = <T>(data: T): Reply<T> => ({ ok: true, status: 200, data });
const refused = (status: number, error: string): Reply<never> => ({ ok: false, failure: 'refused', status, error });
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const question = (id: string) => ({ id, q: `What about\n${id}?`, blocks: [], asked: null });
const planOf = (sessions: string[], ...waiting: string[]) => ({ id: ID, topic: 'offline', sessions, waiting: waiting.map(question) }) as unknown as PlanSummary;
const chat = (state = 'idle', mode = 'chat') => ({ name: CHAT, claude: { state, mode } }) as Session;

function world({ sessions = [] as Session[], link = 'live' as Link } = {}) {
  const listeners = new Set<() => void>();
  const planListeners = new Set<(event: PlanEvent) => void>();
  const calls: string[] = [];
  const sent: { session: string; text: string; mode: string }[] = [];
  const drafts = new Map<string, string>();
  const discarded: string[] = [];
  const timers: (() => void)[] = [];
  let now = 0;
  const server = {
    plans: [planOf([CHAT], 'q1', 'q2')],
    wait: null as Promise<void> | null,
    answer: ok({ ok: true }) as Reply<{ ok: boolean }>,
    item: { state: 'sent', error: null } as Pick<OutboxItem, 'state' | 'error'>,
    down: false,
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
    outbox: {
      async send(session, text, mode) {
        sent.push({ session, text, mode });
        await server.wait;
        if (server.item.state === 'failed') drafts.set(session, [drafts.get(session), text].filter(Boolean).join('\n'));
        return { id: 'o1', session, text, mode, at: 0, ...server.item };
      },
      discard: (_, id) => void discarded.push(id),
      draft: session => drafts.get(session) ?? '',
      setDraft: (session, text) => void drafts.set(session, text),
    },
    ports: {
      now: () => now,
      after(_, fn) {
        timers.push(fn);
        return () => {};
      },
    },
  });
  return {
    plans, calls, sent, server, drafts, discarded,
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
  test('goes to the live chat with the sentence of the web', async () => {
    const w = world({ sessions: [chat()] });
    await settle();
    expect(await w.plans.answer(ID, 'q1', '  Keep\nboth ')).toEqual({ ok: true });
    const text = 'Plan offline, answer to q1 ("What about q1?"): Keep both — record it with plan answer q1 "<this answer>" --plan offline, then carry on with the plan.';
    expect(w.sent).toEqual([{ session: CHAT, text, mode: 'now' }]);
    expect(w.calls).toEqual(['plans']);
  });

  test('a long question is cut in the sentence', () => {
    const text = answerMessage('offline', { ...question('q1'), q: 'x'.repeat(400) }, 'Yes');
    expect(text).toContain(`("${'x'.repeat(159)}…")`);
  });

  test.each([
    ['no chat', []],
    ['an ended chat', [chat('ended')]],
    ['a terminal', [chat('idle', 'terminal')]],
  ])('is recorded on the server with %s', async (_, sessions) => {
    const w = world({ sessions });
    await settle();
    expect(await w.plans.answer(ID, 'q1', 'Yes')).toEqual({ ok: true });
    expect(w.sent).toEqual([]);
    expect(w.calls).toContain(`answer ${ID} q1 Yes`);
  });

  test('is not sent into a permission prompt', async () => {
    const w = world({ sessions: [chat('permission')] });
    await settle();
    expect(await w.plans.answer(ID, 'q1', 'Yes')).toMatchObject({ ok: false });
    expect(w.sent).toEqual([]);
    expect(w.open()).toEqual(['q1', 'q2']);
  });

  test('a second tap sends nothing and the question leaves the list at once', async () => {
    const w = world({ sessions: [chat()] });
    w.plans.open(ID);
    await settle();
    const { wait, release } = held();
    w.server.wait = wait;
    const taps = [w.plans.answer(ID, 'q1', 'Yes'), w.plans.answer(ID, 'q1', 'Yes')];
    expect(w.open()).toEqual(['q2']);
    expect(w.plans.detail(ID)!.waiting.map(one => one.id)).toEqual(['q2']);
    release();
    expect(await Promise.all(taps)).toEqual([{ ok: true }, { ok: true }]);
    expect(await w.plans.answer(ID, 'q1', 'Yes')).toEqual({ ok: true });
    expect(w.sent).toHaveLength(1);
    await w.plans.refresh();
    expect(w.open()).toEqual(['q2']);
  });

  test('a refused answer brings the question back and can be tried again', async () => {
    const w = world();
    await settle();
    w.server.answer = refused(409, 'the plan is being written');
    const answer = w.plans.answer(ID, 'q1', 'Yes');
    expect(w.open()).toEqual(['q2']);
    expect(await answer).toEqual({ ok: false, error: 'the plan is being written' });
    expect(w.open()).toEqual(['q1', 'q2']);
    w.server.answer = ok({ ok: true });
    expect(await w.plans.answer(ID, 'q1', 'Yes')).toEqual({ ok: true });
    expect(w.open()).toEqual(['q2']);
  });

  test('a message the chat did not take leaves nothing behind there', async () => {
    const w = world({ sessions: [chat()] });
    await settle();
    w.drafts.set(CHAT, 'Half a thought');
    w.server.item = { state: 'failed', error: 'busy' };
    expect(await w.plans.answer(ID, 'q1', 'Yes')).toEqual({ ok: false, error: 'busy' });
    expect(w.open()).toEqual(['q1', 'q2']);
    expect(w.discarded).toEqual(['o1']);
    expect(w.drafts.get(CHAT)).toBe('Half a thought');
  });

  test('an unconfirmed answer keeps the text and the question comes back if the server still asks', async () => {
    const w = world({ sessions: [chat()] });
    await settle();
    w.plans.setDraft(ID, 'q1', 'Yes');
    w.server.item = { state: 'unconfirmed', error: 'Not confirmed' };
    expect(await w.plans.answer(ID, 'q1', 'Yes')).toMatchObject({ ok: false, unconfirmed: true });
    expect(w.plans.draft(ID, 'q1')).toBe('Yes');
    expect(w.plans.failure(ID, 'q1')).toStartWith('Not confirmed');
    await w.plans.refresh();
    expect(w.open()).toEqual(['q2']);
    await w.pass(ANSWER_HOLD_MS);
    expect(w.open()).toEqual(['q1', 'q2']);
    expect(w.plans.draft(ID, 'q1')).toBe('Yes');
    expect(w.plans.failure(ID, 'q1')).toStartWith('Not confirmed');
  });

  test('a sent answer that the plan never records comes back and says so', async () => {
    const w = world({ sessions: [chat()] });
    await settle();
    await w.plans.answer(ID, 'q1', 'Yes');
    await w.plans.refresh();
    expect(w.open()).toEqual(['q2']);
    await w.pass(ANSWER_HOLD_MS);
    expect(w.open()).toEqual(['q1', 'q2']);
    expect(w.plans.failure(ID, 'q1')).toStartWith('Sent, but');
  });

  test('a question that was recorded and is asked again is shown', async () => {
    const w = world({ sessions: [chat()] });
    await settle();
    await w.plans.answer(ID, 'q1', 'Yes');
    w.server.plans = [planOf([CHAT], 'q2')];
    await w.plans.refresh();
    w.server.plans = [planOf([CHAT], 'q1', 'q2')];
    await w.plans.refresh();
    expect(w.open()).toEqual(['q1', 'q2']);
    expect(w.plans.failure(ID, 'q1')).toBeNull();
  });

  test('an unconfirmed answer that was recorded is cleared away', async () => {
    const w = world({ sessions: [chat()] });
    await settle();
    w.plans.setDraft(ID, 'q1', 'Yes');
    w.server.item = { state: 'unconfirmed', error: 'Not confirmed' };
    await w.plans.answer(ID, 'q1', 'Yes');
    w.server.plans = [planOf([CHAT], 'q2')];
    await w.plans.refresh();
    expect(w.plans.draft(ID, 'q1')).toBe('');
    expect(w.plans.failure(ID, 'q1')).toBeNull();
  });

  test('the text and the error of an answer stay in the store until it is taken', async () => {
    const w = world();
    await settle();
    w.plans.setDraft(ID, 'q1', 'Yes');
    w.server.answer = refused(409, 'the plan is being written');
    await w.plans.answer(ID, 'q1', 'Yes');
    expect(w.plans.draft(ID, 'q1')).toBe('Yes');
    expect(w.plans.failure(ID, 'q1')).toBe('the plan is being written');
    w.server.answer = ok({ ok: true });
    await w.plans.answer(ID, 'q1', 'Yes');
    expect(w.plans.draft(ID, 'q1')).toBe('');
    expect(w.plans.failure(ID, 'q1')).toBeNull();
  });

  test('is checked before anything is sent', async () => {
    const w = world();
    await settle();
    expect(await w.plans.answer(ID, 'q9', 'Yes')).toMatchObject({ ok: false });
    expect(await w.plans.answer(ID, 'q1', ' \n ')).toMatchObject({ ok: false });
    expect(await w.plans.answer(ID, 'q1', 'x'.repeat(MAX_ANSWER + 1))).toMatchObject({ ok: false });
    w.setLink('offline');
    expect(await w.plans.answer(ID, 'q1', 'Yes')).toMatchObject({ ok: false });
    expect(w.calls).toEqual(['plans']);
    expect(w.open()).toEqual(['q1', 'q2']);
  });
});
