import { describe, expect, test } from 'bun:test';
import type { Reply } from '../src/core/api';
import type { DashState, Link, Session, SideReply } from '../src/core/contract';
import { createOutbox, type WriteOutcome } from '../src/core/outbox';
import { createSides, quoteInto } from '../src/core/side';

const PARENT = 'claude-shop';
const SIDE = 'claude-side-1';

const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const refused: Reply<never> = { ok: false, failure: 'refused', status: 500, error: 'no room' };
const opened = (name: string): Reply<SideReply> => ({ ok: true, status: 200, data: { ok: true, name } as SideReply });

function world() {
  const listeners = new Set<() => void>();
  const opens: string[] = [];
  const stops: string[] = [];
  const store = new Map<string, string>();
  const sent: { session: unknown; text: unknown }[] = [];
  const forgotten: string[] = [];
  let timers: (() => void)[] = [];
  let link: Link = 'live';
  let ids = 0;
  let state = { settings: {}, runtime: { sessions: [] } } as unknown as DashState;
  const server = { reply: null as Reply<SideReply> | null, wait: null as Promise<void> | null, stop: { kind: 'ok', reply: { ok: true } } as WriteOutcome, send: { kind: 'ok', reply: { ok: true } } as WriteOutcome };
  const restart = () =>
    createOutbox({
      ports: { now: () => 1_000, newId: () => `o${++ids}`, after: () => () => {}, kv: { get: key => store.get(key) ?? null, set: (key, value) => void store.set(key, value), remove: key => void store.delete(key) } },
      write: async (_, body) => {
        sent.push({ session: body.session, text: body.text });
        return server.send;
      },
      link: () => link,
    });
  const outbox = restart();
  const sides = createSides({
    api: {
      async sideOpen(session) {
        opens.push(session);
        const name = `claude-side-${opens.length}`;
        await server.wait;
        return server.reply ?? opened(name);
      },
    },
    connection: {
      link: () => link,
      sessions: () => state.runtime.sessions,
      state: () => state,
      subscribe(fn) {
        listeners.add(fn);
        return () => void listeners.delete(fn);
      },
      retry: () => {},
    },
    outbox,
    async stop(session) {
      stops.push(session);
      return server.stop;
    },
    forget: name => void forgotten.push(name),
    after(_, fn) {
      timers.push(fn);
      return () => {};
    },
  });
  const tell = () => {
    for (const fn of [...listeners]) fn();
  };
  return {
    sides, opens, stops, sent, server, outbox, restart, forgotten,
    wait() {
      for (const fn of timers.splice(0)) fn();
    },
    publish(known: Record<string, { name: string; at: number }>) {
      state = { ...state, runtime: { ...state.runtime, sides: known } };
      tell();
    },
    setSessions(sessions: unknown[], accounts?: unknown[]) {
      state = { ...state, settings: { accounts }, runtime: { ...state.runtime, sessions: sessions as Session[] } } as DashState;
    },
    setLink(next: Link) {
      link = next;
      tell();
    },
  };
}

async function running() {
  const w = world();
  await w.sides.ask(PARENT, 'Why?');
  w.publish({ [PARENT]: { name: SIDE, at: 500 } });
  expect(w.sides.of(PARENT)).toEqual({ phase: 'open', name: SIDE, at: 500, error: null, asked: null });
  return w;
}

function held() {
  let release = () => {};
  const wait = new Promise<void>(resolve => (release = resolve));
  return { wait, release };
}

describe('asking', () => {
  test('two quick questions make one side chat and both arrive', async () => {
    const w = world();
    const { wait, release } = held();
    w.server.wait = wait;
    const asked = [w.sides.ask(PARENT, 'Why?'), w.sides.ask(PARENT, 'And how?'), w.sides.ask(PARENT, 'Why?')];
    expect(w.sides.of(PARENT)).toMatchObject({ phase: 'opening', asked: 'Why?\n\nAnd how?' });
    release();
    await Promise.all(asked);
    await settle();
    expect(w.opens).toEqual([PARENT]);
    expect(w.sent).toEqual([{ session: SIDE, text: 'Why?' }, { session: SIDE, text: 'And how?' }]);
  });

  test('a later question goes to the same side chat', async () => {
    const w = await running();
    await w.sides.ask(PARENT, 'And how?');
    expect(w.opens).toEqual([PARENT]);
    expect(w.sent.at(-1)).toEqual({ session: SIDE, text: 'And how?' });
  });

  test('the state that arrives before the reply opens it once', async () => {
    const w = world();
    const { wait, release } = held();
    w.server.wait = wait;
    const asked = w.sides.ask(PARENT, 'Why?');
    await settle();
    w.publish({ [PARENT]: { name: SIDE, at: 500 } });
    release();
    await asked;
    await settle();
    expect(w.sides.of(PARENT)).toMatchObject({ phase: 'open', name: SIDE, asked: null });
    expect(w.sent).toEqual([{ session: SIDE, text: 'Why?' }]);
  });

  test('a failed open keeps the question and can be tried again', async () => {
    const w = world();
    w.server.reply = refused;
    await w.sides.ask(PARENT, 'Why?');
    expect(w.sides.of(PARENT)).toEqual({ phase: 'none', name: null, at: null, error: 'no room', asked: 'Why?' });
    expect(w.sent).toEqual([]);
    w.server.reply = null;
    await w.sides.ask(PARENT, 'Why?');
    await settle();
    expect(w.sent).toHaveLength(1);
    expect(w.sides.of(PARENT)).toMatchObject({ phase: 'opening', error: null });
  });

  test('without a line nothing is opened and the question stays', async () => {
    const w = world();
    w.setLink('offline');
    await w.sides.ask(PARENT, 'Why?');
    expect(w.opens).toEqual([]);
    expect(w.sides.of(PARENT)).toMatchObject({ phase: 'none', asked: 'Why?', error: expect.any(String) });
  });

  test('a question that was not sent is still there after a restart', async () => {
    const w = await running();
    w.server.send = { kind: 'refused', status: 409, error: 'busy', dropped: false };
    await w.sides.ask(PARENT, 'And how?');
    w.server.send = { kind: 'unconfirmed', error: 'Not confirmed' };
    await w.sides.ask(PARENT, 'And when?');
    const box = w.restart();
    expect(box.draft(SIDE)).toBe('And how?');
    expect(box.items(SIDE).at(-1)).toMatchObject({ text: 'And when?', state: 'unconfirmed' });
  });
});

describe('the end of a side chat', () => {
  test('one the server dropped is gone and the next question makes a new one', async () => {
    const w = await running();
    w.publish({});
    expect(w.sides.of(PARENT)).toEqual({ phase: 'gone', name: null, at: null, error: null, asked: null });
    await w.sides.ask(PARENT, 'Again?');
    await settle();
    expect(w.opens).toEqual([PARENT, PARENT]);
    expect(w.sent.at(-1)).toEqual({ session: 'claude-side-2', text: 'Again?' });
  });

  test('is not decided from an old state', async () => {
    const w = await running();
    w.setLink('stale');
    w.publish({});
    expect(w.sides.of(PARENT).phase).toBe('open');
    w.setLink('live');
    expect(w.sides.of(PARENT).phase).toBe('gone');
  });

  test('discard stops the side chat and it does not come back', async () => {
    const w = await running();
    await w.sides.discard(PARENT);
    expect(w.stops).toEqual([SIDE]);
    expect(w.sides.of(PARENT).phase).toBe('none');
    w.publish({ [PARENT]: { name: SIDE, at: 500 } });
    expect(w.sides.of(PARENT).phase).toBe('none');
    w.publish({});
    expect(w.sides.of(PARENT).phase).toBe('none');
  });

  test('discard while it is being made stops it as soon as it has a name', async () => {
    const w = world();
    const { wait, release } = held();
    w.server.wait = wait;
    const asked = w.sides.ask(PARENT, 'Why?');
    await w.sides.discard(PARENT);
    expect(w.stops).toEqual([]);
    release();
    await asked;
    await settle();
    expect(w.stops).toEqual([SIDE]);
    expect(w.sent).toEqual([]);
    expect(w.sides.of(PARENT).phase).toBe('none');
  });

  test('a failed discard brings the side chat back', async () => {
    const w = await running();
    w.server.stop = { kind: 'unconfirmed', error: 'Not confirmed' };
    await w.sides.discard(PARENT);
    expect(w.sides.of(PARENT)).toMatchObject({ phase: 'open', name: SIDE, error: 'Not confirmed' });
  });

  test('a running side chat is found after a restart', () => {
    const w = world();
    w.publish({ [PARENT]: { name: SIDE, at: 500 } });
    expect(w.sides.of(PARENT)).toMatchObject({ phase: 'open', name: SIDE, at: 500 });
    expect(w.opens).toEqual([]);
  });
});

describe('a name the server uses again', () => {
  const sameName = () => {
    const w = world();
    w.server.reply = opened(SIDE);
    return w;
  };

  test('is a new side chat after a discard, and the old one is forgotten', async () => {
    const w = sameName();
    await w.sides.ask(PARENT, 'Why?');
    w.publish({ [PARENT]: { name: SIDE, at: 500 } });
    await w.sides.discard(PARENT);
    expect(w.forgotten).toEqual([SIDE]);
    await w.sides.ask(PARENT, 'Again?');
    await settle();
    w.publish({ [PARENT]: { name: SIDE, at: 900 } });
    expect(w.sides.of(PARENT)).toEqual({ phase: 'open', name: SIDE, at: 900, error: null, asked: null });
  });

  test('is forgotten when another device made the new side chat', async () => {
    const w = await running();
    w.publish({ [PARENT]: { name: SIDE, at: 500 } });
    expect(w.forgotten).toEqual([]);
    w.publish({ [PARENT]: { name: SIDE, at: 900 } });
    expect(w.forgotten).toEqual([SIDE]);
    expect(w.sides.of(PARENT)).toMatchObject({ phase: 'open', at: 900 });
  });

  test('comes back after a discard that was faster than the first listing', async () => {
    const w = sameName();
    const { wait, release } = held();
    w.server.wait = wait;
    const first = w.sides.ask(PARENT, 'Why?');
    await w.sides.discard(PARENT);
    release();
    await first;
    w.server.wait = null;
    await w.sides.ask(PARENT, 'Again?');
    await settle();
    w.publish({ [PARENT]: { name: SIDE, at: 900 } });
    expect(w.sides.of(PARENT)).toMatchObject({ phase: 'open', name: SIDE, at: 900 });
  });
});

describe('an open whose reply was lost', () => {
  const lost: Reply<never> = { ok: false, failure: 'lost', status: null, error: 'lost' };

  test('puts the question back in the box and never sends it by itself', async () => {
    const w = world();
    w.server.reply = lost;
    await w.sides.ask(PARENT, 'Why?');
    expect(w.outbox.draft(`side:${PARENT}`)).toBe('Why?');
    w.publish({ [PARENT]: { name: SIDE, at: 500 } });
    expect(w.sides.of(PARENT)).toEqual({ phase: 'open', name: SIDE, at: 500, error: null, asked: null });
    expect(w.outbox.draft(`side:${PARENT}`)).toBe('Why?');
    expect(w.sent).toEqual([]);
  });

  test('after a discard the side chat is stopped when it shows up', async () => {
    const w = world();
    const { wait, release } = held();
    w.server.wait = wait;
    w.server.reply = lost;
    const asked = w.sides.ask(PARENT, 'Why?');
    await w.sides.discard(PARENT);
    release();
    await asked;
    expect(w.outbox.draft(`side:${PARENT}`)).toBe('');
    w.publish({ [PARENT]: { name: SIDE, at: 500 } });
    expect(w.sides.of(PARENT).phase).toBe('none');
    expect(w.stops).toEqual([SIDE]);
  });

  test('a discard is not remembered for ever', async () => {
    const w = world();
    const { wait, release } = held();
    w.server.wait = wait;
    w.server.reply = lost;
    const asked = w.sides.ask(PARENT, 'Why?');
    await w.sides.discard(PARENT);
    release();
    await asked;
    w.wait();
    w.publish({ [PARENT]: { name: SIDE, at: 500 } });
    expect(w.sides.of(PARENT).phase).toBe('open');
    expect(w.stops).toEqual([]);
  });
});

test('a side chat that ends before it is listed does not stay opening', async () => {
  const w = world();
  await w.sides.ask(PARENT, 'Why?');
  expect(w.sides.of(PARENT).phase).toBe('opening');
  w.wait();
  expect(w.sides.of(PARENT).phase).toBe('gone');
});

test('a question refused by a side chat that is gone moves to the box of the next one', async () => {
  const w = await running();
  w.server.send = { kind: 'refused', status: 404, error: 'unknown session', dropped: false };
  const asked = w.sides.ask(PARENT, 'And how?');
  w.publish({});
  await asked;
  expect(w.outbox.draft(`side:${PARENT}`)).toBe('And how?');
  expect(w.outbox.draft(SIDE)).toBe('');
});

test('only a chat of Claude with a conversation can have one', () => {
  const w = world();
  const session = (name: string, more = {}) => ({ name, claude: { mode: 'chat', sessionId: 's', account: 'a', ...more } });
  w.setSessions(
    [session('good'), session('terminal', { mode: 'terminal' }), session('new', { sessionId: null }), session('side', { side: 'good' }), session('codex', { account: 'b' })],
    [{ id: 'a', provider: 'claude' }, { id: 'b', provider: 'codex' }],
  );
  expect(['good', 'terminal', 'new', 'side', 'codex', 'missing'].filter(w.sides.allowed)).toEqual(['good']);
});

test('a quote goes under what is already in the draft', () => {
  const { outbox } = world();
  quoteInto(outbox, PARENT, 'One\n\nTwo\n');
  expect(outbox.draft(PARENT)).toBe('> One\n> \n> Two\n\n');
  outbox.setDraft(PARENT, 'My words');
  quoteInto(outbox, PARENT, 'Three');
  expect(outbox.draft(PARENT)).toBe('My words\n\n> Three\n\n');
});
