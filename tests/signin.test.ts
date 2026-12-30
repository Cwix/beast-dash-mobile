import { describe, expect, test } from 'bun:test';
import type { Reply } from '../src/core/api';
import type { Auth, DashState, Link, Session, SignInRun } from '../src/core/contract';
import { accountCards, createSignIns, signInCard, timeLeft } from '../src/core/signin';

const URL_1 = 'https://claude.com/cai/oauth/authorize?code=true&client_id=demo&state=s1';
const DEVICE = 'https://auth.openai.com/codex/device';
const CODE = 'abc123#s1';
const LOST: Reply<never> = { ok: false, failure: 'lost', status: null, error: 'No connection to the server' };
const refused = (error: string): Reply<never> => ({ ok: false, failure: 'refused', status: 409, error });
const fine = <T>(data: T): Reply<T> => ({ ok: true, status: 200, data });
const OK = fine({ ok: true });
const run = (id: string, state: string, more: Partial<SignInRun> = {}): SignInRun => ({ id, state, url: state === 'starting' ? null : URL_1, deviceCode: null, endsAt: 900_000, message: '', ...more });

function phone(first: Partial<Auth> = {}) {
  const listeners = new Set<() => void>();
  const calls: string[] = [];
  const timers: (() => void)[] = [];
  const net = { link: 'live' as Link, retries: 0 };
  const replies: Record<string, Reply<never>[]> = { start: [], code: [], cancel: [], send: [] };
  const held: Promise<void>[] = [];
  let auth: Record<string, Auth> = { personal: { provider: 'claude', loggedIn: false, needsLogin: true, retry: [], login: null, ...first } };
  const answer = async <T>(what: string, call: string, normal: Reply<T>): Promise<Reply<T>> => {
    calls.push(call);
    await held.shift();
    return replies[what]!.shift() ?? normal;
  };
  let started = 0;
  const signIns = createSignIns({
    api: {
      signInStart: account => answer('start', `start ${account}`, fine({ ok: true, login: run(`l${++started}`, 'starting') })),
      signInCode: (account, id, code) => answer('code', `code ${account} ${id} ${code}`, OK),
      signInCancel: account => answer('cancel', `cancel ${account}`, OK),
      sendFailed: (session, dismiss) => answer('send', `${dismiss ? 'dismiss' : 'send'} ${session}`, OK),
    },
    connection: {
      link: () => net.link,
      state: () => ({ claude: { auth } }) as unknown as DashState,
      subscribe(fn) {
        listeners.add(fn);
        return () => void listeners.delete(fn);
      },
      retry: () => void net.retries++,
    },
    ports: { after: (_, fn) => (timers.push(fn), () => {}) },
  });
  const push = (change: Partial<Auth>) => {
    auth = { ...auth, personal: { ...auth.personal!, ...change } };
    for (const fn of listeners) fn();
  };
  return { signIns, calls, net, timers, replies, held, push, view: () => signIns.of('personal') };
}

const waiting = async () => {
  const p = phone();
  await p.signIns.open('personal');
  p.push({ login: run('l1', 'waiting') });
  return p;
};

describe('a sign-in', () => {
  test('goes from the page to the code to signed in', async () => {
    const p = phone();
    expect(p.view().phase).toBe('idle');
    const opening = p.signIns.open('personal');
    expect(p.view().phase).toBe('starting');
    await opening;
    expect(p.view()).toMatchObject({ phase: 'starting', url: '' });
    p.push({ login: run('l1', 'waiting') });
    expect(p.view()).toMatchObject({ phase: 'waiting', url: URL_1, endsAt: 900_000, problem: null });
    expect(await p.signIns.code('personal', ` ${CODE}\n`)).toBe(true);
    expect(p.view().phase).toBe('checking');
    p.push({ login: run('l1', 'checking') });
    expect(p.view().phase).toBe('checking');
    p.push({ loggedIn: true, needsLogin: false, login: run('l1', 'ok'), retry: ['claude-a'] });
    expect(p.view()).toMatchObject({ phase: 'ok', url: '', waiting: ['claude-a'] });
    expect(p.calls).toEqual(['start personal', `code personal l1 ${CODE}`]);
  });

  test('that already runs is used again, never started twice', async () => {
    const p = phone({ login: run('web', 'waiting') });
    await p.signIns.open('personal');
    expect(p.view()).toMatchObject({ phase: 'waiting', url: URL_1 });
    expect(p.calls).toEqual([]);
    const q = phone();
    await Promise.all([q.signIns.open('personal'), q.signIns.open('personal')]);
    expect(q.calls).toEqual(['start personal']);
    await q.signIns.open('personal');
    expect(q.calls).toEqual(['start personal']);
  });

  test('that ended starts again and does not show the old result in between', async () => {
    const p = phone({ login: run('old', 'error', { message: 'Login failed' }) });
    expect(p.view()).toMatchObject({ phase: 'failed', problem: 'Login failed', url: '' });
    await p.signIns.open('personal');
    expect(p.view().phase).toBe('starting');
    p.push({ login: run('l1', 'expired') });
    expect(p.view()).toMatchObject({ phase: 'failed', problem: 'This sign-in took too long.' });
  });

  test('that was fine starts again when the login failed once more', async () => {
    const p = phone({ needsLogin: true, login: run('old', 'ok') });
    await p.signIns.open('personal');
    expect(p.calls).toEqual(['start personal']);
    const q = phone({ needsLogin: false, login: run('old', 'ok') });
    await q.signIns.open('personal');
    expect(q.calls).toEqual([]);
  });

  test('shows a page of another site as no page', () => {
    expect(phone({ login: run('l1', 'waiting', { url: 'https://evil.example/oauth/authorize?state=s1' }) }).view().url).toBe('');
  });

  test('of Codex shows the code to enter', () => {
    const p = phone({ provider: 'codex', login: run('l1', 'waiting', { url: DEVICE, deviceCode: 'ABCD-12345' }) });
    expect(p.view()).toMatchObject({ codex: true, phase: 'waiting', url: DEVICE, deviceCode: 'ABCD-12345' });
  });

  test('is the same object until something in it changes', () => {
    const p = phone({ login: run('l1', 'waiting') });
    const before = p.view();
    p.push({});
    expect(p.view()).toBe(before);
    p.push({ retry: ['claude-a'] });
    expect(p.view()).not.toBe(before);
  });
});

describe('a code', () => {
  test('from an earlier page or cut short stays on the phone', async () => {
    const p = await waiting();
    expect(await p.signIns.code('personal', 'abc123#s0')).toBe(false);
    expect(p.view()).toMatchObject({ phase: 'waiting', problem: 'This code is from an earlier page. Open the sign-in page again.' });
    expect(await p.signIns.code('personal', 'abc123')).toBe(false);
    expect(p.view().problem).toContain('not the whole code');
    expect(await p.signIns.code('personal', '  ')).toBe(false);
    expect(p.calls).toEqual(['start personal']);
  });

  test('is sent once for a double tap', async () => {
    const p = await waiting();
    const sent = await Promise.all([p.signIns.code('personal', CODE), p.signIns.code('personal', CODE)]);
    expect(sent).toEqual([true, false]);
    expect(p.calls.filter(call => call.startsWith('code'))).toHaveLength(1);
  });

  test('that got no answer can be pasted again', async () => {
    const p = await waiting();
    p.replies.code!.push(LOST);
    expect(await p.signIns.code('personal', CODE)).toBe(false);
    expect(p.view()).toMatchObject({ phase: 'waiting', problem: 'The code did not arrive. Paste it again.' });
    expect(await p.signIns.code('personal', CODE)).toBe(true);
    expect(p.view()).toMatchObject({ phase: 'checking', problem: null });
  });

  test('that arrived although the answer was lost goes on', async () => {
    const p = await waiting();
    p.replies.code!.push(LOST);
    await p.signIns.code('personal', CODE);
    p.push({ login: run('l1', 'checking') });
    expect(p.view()).toMatchObject({ phase: 'checking', problem: null });
  });

  test('that is wrong ends the sign-in with the words of the server', async () => {
    const p = await waiting();
    await p.signIns.code('personal', CODE);
    p.push({ login: run('l1', 'error', { message: 'Login failed: not accepted' }) });
    expect(p.view()).toMatchObject({ phase: 'failed', problem: 'Login failed: not accepted' });
  });

  test('never becomes part of what the screen reads', async () => {
    const p = await waiting();
    await p.signIns.code('personal', CODE);
    expect(JSON.stringify(p.view())).not.toContain('abc123');
  });
});

describe('a sign-in asked for before the server was reached', () => {
  test('uses the one that already runs there', async () => {
    const p = phone();
    p.net.link = 'stale';
    await p.signIns.open('personal');
    expect(p.view().phase).toBe('starting');
    p.net.link = 'live';
    p.push({ login: run('l7', 'waiting') });
    expect(p.view()).toMatchObject({ phase: 'waiting', url: URL_1 });
    expect(p.calls).toEqual([]);
  });

  test('starts when none runs there', async () => {
    const p = phone();
    p.net.link = 'connecting';
    await p.signIns.open('personal');
    p.net.link = 'live';
    p.push({});
    expect(p.calls).toEqual(['start personal']);
  });

  test('says so when the server cannot be reached, and can be tried again', async () => {
    const p = phone();
    p.net.link = 'stale';
    await p.signIns.open('personal');
    p.net.link = 'offline';
    p.push({});
    expect(p.view()).toMatchObject({ phase: 'failed', problem: 'The server did not answer. Try again.' });
    await p.signIns.open('personal');
    expect(p.net.retries).toBe(1);
    expect(p.view().phase).toBe('starting');
    expect(p.calls).toEqual([]);
  });
});

test('a login that expires again right away is not called signed in', () => {
  const p = phone({ login: run('l1', 'ok') });
  expect(p.view().phase).toBe('idle');
});

describe('a sign-in the server no longer has', () => {
  test('is done when the login works, and stopped when it does not', async () => {
    const p = await waiting();
    p.push({ login: null, loggedIn: true, needsLogin: false });
    expect(p.view().phase).toBe('ok');
    const q = await waiting();
    q.push({ login: null, loggedIn: null, needsLogin: false });
    expect(q.view()).toMatchObject({ phase: 'failed', problem: 'The sign-in stopped on the server. Start again.' });
    await q.signIns.open('personal');
    expect(q.calls).toEqual(['start personal', 'start personal']);
  });

  test('is kept until the server sent its state again, also on a connection that died silently', async () => {
    const p = phone();
    await p.signIns.open('personal');
    p.push({});
    expect(p.view().phase).toBe('starting');
    p.timers.shift()!();
    expect(p.net.retries).toBe(1);
    p.net.link = 'stale';
    p.push({});
    expect(p.view().phase).toBe('starting');
    p.net.link = 'live';
    p.push({ login: null });
    expect(p.view().phase).toBe('failed');
  });

  test('is not looked for again when it arrived', async () => {
    const p = await waiting();
    p.timers.shift()!();
    expect(p.net.retries).toBe(0);
  });

  test('is signed in although the answer to the code was lost', async () => {
    const p = await waiting();
    p.replies.code!.push(LOST);
    await p.signIns.code('personal', CODE);
    p.push({ loggedIn: true, needsLogin: false, login: null, retry: ['claude-a'] });
    expect(p.view()).toMatchObject({ phase: 'ok', problem: null, waiting: ['claude-a'] });
  });


  test('is closed for good after a cancel', async () => {
    const p = await waiting();
    expect(await p.signIns.cancel('personal')).toBe(true);
    expect(p.view().phase).toBe('idle');
    p.push({ login: null });
    expect(p.view().phase).toBe('idle');
    const q = await waiting();
    q.replies.cancel!.push(LOST);
    expect(await q.signIns.cancel('personal')).toBe(false);
    expect(q.view()).toMatchObject({ phase: 'waiting', problem: 'The server did not answer. Try again.' });
  });

  test('cancelled before the server answered can be started again', async () => {
    const p = phone();
    let release = () => {};
    p.held.push(new Promise<void>(done => (release = done)));
    const opening = p.signIns.open('personal');
    await p.signIns.cancel('personal');
    release();
    await opening;
    expect(p.view().phase).toBe('idle');
    await p.signIns.open('personal');
    expect(p.calls).toEqual(['start personal', 'cancel personal', 'start personal']);
  });

  test('is not started for an account that is signed in', async () => {
    const p = phone({ loggedIn: true, needsLogin: false, retry: ['claude-a'] });
    await p.signIns.open('personal');
    expect(p.calls).toEqual([]);
    expect(p.view()).toMatchObject({ phase: 'ok', waiting: ['claude-a'] });
  });
});

test('a start without an answer says so, and shows the sign-in if it did start', async () => {
  const p = phone();
  p.replies.start!.push(LOST);
  await p.signIns.open('personal');
  expect(p.view()).toMatchObject({ phase: 'failed', problem: 'The server did not answer. Try again.' });
  p.push({ login: run('l1', 'waiting') });
  expect(p.view()).toMatchObject({ phase: 'waiting', problem: null });
  await p.signIns.open('personal');
  expect(p.calls).toEqual(['start personal']);
});

test('a phone that is no longer paired asks the connection to look', async () => {
  const p = phone();
  p.replies.start!.push({ ok: false, failure: 'unpaired', status: 401, error: 'pair this device first' });
  await p.signIns.open('personal');
  expect(p.net.retries).toBe(1);
});

describe('sending the failed message again', () => {
  test('takes the chats one after another and goes on after a refusal', async () => {
    const p = phone({ needsLogin: false, retry: ['a', 'b', 'c'] });
    p.replies.send!.push(OK as Reply<never>, refused('The chat is busy, wait until it is idle'));
    const all = p.signIns.sendAgain(['a', 'b', 'c']);
    expect(p.view().sending).toEqual(['a']);
    expect(await all).toEqual({ ok: false, error: 'The chat is busy, wait until it is idle' });
    expect(p.calls).toEqual(['send a', 'send b', 'send c']);
    expect(p.view().sending).toEqual([]);
  });

  test('stops when the server is left', async () => {
    const p = phone({ needsLogin: false, loggedIn: true, retry: ['claude-a', 'claude-b'] });
    const sending = p.signIns.sendAgain(['claude-a', 'claude-b']);
    p.signIns.clear();
    await sending;
    expect(p.calls).toEqual(['send claude-a']);
  });

  test('happens once for a double tap', async () => {
    const p = phone({ needsLogin: false, retry: ['a'] });
    await Promise.all([p.signIns.sendAgain(['a']), p.signIns.sendAgain(['a'])]);
    expect(p.calls).toEqual(['send a']);
  });

  test('is not called failed when only the answer was lost', async () => {
    const p = phone({ needsLogin: false, retry: ['a'] });
    p.replies.send!.push(LOST);
    expect(await p.signIns.sendAgain(['a'])).toEqual({ ok: false, error: 'Not confirmed. Look in the chat before you send it again.' });
    expect(await p.signIns.dismiss('a')).toEqual({ ok: true });
    expect(p.calls).toEqual(['send a', 'dismiss a']);
  });
});

describe('the cards', () => {
  const session = (more: object = {}) => ({ name: 'claude-a', claude: { mode: 'chat', account: 'personal', ...more } }) as unknown as Session;
  const state = (auth?: Record<string, Partial<Auth>>) => ({ claude: { auth } }) as unknown as DashState;

  test('are for a chat of an account that needs it', () => {
    const expired = state({ personal: { needsLogin: true, retry: ['claude-a'], login: null } });
    expect(signInCard(expired, session())).toMatchObject({ kind: 'expired', account: 'personal' });
    expect(signInCard(expired, session({ apiProvider: 'x' }))).toBeNull();
    expect(signInCard(expired, session({ account: 'work' }))).toBeNull();
    expect(signInCard(state(), session())).toBeNull();
    expect(signInCard(null, session())).toBeNull();
  });

  test('of the accounts name what is open, expired or not answered', () => {
    const auth = {
      personal: { needsLogin: true, retry: [], login: null },
      work: { needsLogin: true, retry: ['b'], login: run('l', 'waiting') },
      codex: { needsLogin: false, retry: ['c'], login: null },
      other: { needsLogin: false, retry: [], login: null },
    };
    expect(accountCards(state(auth)).map(({ account, kind }) => `${account} ${kind}`)).toEqual(['personal expired', 'work open', 'codex retry']);
    expect(accountCards(state())).toEqual([]);
    expect(accountCards(null)).toEqual([]);
  });
});

test('the time left is left out when the clocks do not agree', () => {
  expect(timeLeft(872_000, 0)).toBe('14:32');
  expect(timeLeft(5_000, 0)).toBe('0:05');
  expect(timeLeft(0, 1)).toBe('');
  expect(timeLeft(3_600_000, 0)).toBe('');
  expect(timeLeft(null, 0)).toBe('');
});
