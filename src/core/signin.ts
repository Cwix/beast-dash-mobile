import type { Api, Reply } from './api';
import type { Auth, Connection, DashState, Ports, Session, SignInRun } from './contract';
import SHARED_CHAT from './shared-chat.cjs';

export const LOCAL_MS = 4_000;
export const LOGIN_MS = 15 * 60_000;

const NOT_STARTED = 'The server did not answer. Try again.';
const NOT_ARRIVED = 'The code did not arrive. Paste it again.';
const NOT_CONFIRMED = 'Not confirmed. Look in the chat before you send it again.';
const EXPIRED = 'This sign-in took too long.';
const STOPPED = 'The sign-in stopped on the server. Start again.';
const FAILED = 'The sign-in failed.';

export type SignInPhase = 'idle' | 'starting' | 'waiting' | 'checking' | 'ok' | 'failed';

export interface SignInView {
  codex: boolean;
  phase: SignInPhase;
  url: string;
  deviceCode: string | null;
  endsAt: number | null;
  problem: string | null;
  waiting: string[];
  sending: string[];
}

export interface AccountCard {
  account: string;
  kind: 'expired' | 'open' | 'retry';
  waiting: string[];
}

export type SendAgain = { ok: true } | { ok: false; error: string };

export interface SignInsDeps {
  api: Pick<Api, 'signInStart' | 'signInCode' | 'signInCancel' | 'sendFailed'>;
  connection: Pick<Connection, 'link' | 'state' | 'subscribe' | 'retry'>;
  ports: Pick<Ports, 'after'>;
}

export interface SignIns {
  of(account: string): SignInView;
  subscribe(fn: () => void): () => void;
  open(account: string): Promise<void>;
  code(account: string, text: string): Promise<boolean>;
  cancel(account: string): Promise<boolean>;
  sendAgain(sessions: string[]): Promise<SendAgain>;
  dismiss(session: string): Promise<SendAgain>;
  clear(): void;
}

interface Attempt {
  starting: boolean;
  local: SignInRun | null;
  asked: boolean;
  waits: boolean;
  seen: string | null;
  closed: string | null;
  sent: string | null;
  problem: { id: string | null; text: string } | null;
}

const { loginLive } = SHARED_CHAT;

const signedIn = (auth: Auth | undefined) => auth?.loggedIn === true && !auth.needsLogin;

export const signInCard = (state: DashState | null, session: Session | undefined) =>
  session ? SHARED_CHAT.signInCard(state?.claude?.auth, session.name, session.claude) : null;

export function accountCards(state: DashState | null): AccountCard[] {
  return Object.entries(state?.claude?.auth ?? {}).flatMap(([account, { needsLogin, login, retry }]): AccountCard[] => {
    if (needsLogin) return [{ account, kind: loginLive(login) ? 'open' : 'expired', waiting: retry }];
    return retry.length ? [{ account, kind: 'retry', waiting: retry }] : [];
  });
}

export function timeLeft(endsAt: number | null, now: number): string {
  const left = endsAt === null ? 0 : endsAt - now;
  if (left <= 0 || left > LOGIN_MS + 60_000) return '';
  const seconds = Math.ceil(left / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function createSignIns({ api, connection, ports }: SignInsDeps): SignIns {
  const listeners = new Set<() => void>();
  const attempts = new Map<string, Attempt>();
  const views = new Map<string, { key: string; view: SignInView }>();
  const sending = new Set<string>();
  let round = 0;

  const tell = () => {
    for (const fn of [...listeners]) fn();
  };
  const authOf = (account: string): Auth | undefined => connection.state()?.claude?.auth?.[account];
  const attemptOf = (account: string): Attempt => {
    const known = attempts.get(account) ?? { starting: false, waits: false, local: null, asked: false, seen: null, closed: null, sent: null, problem: null };
    attempts.set(account, known);
    return known;
  };

  const runOf = (account: string): SignInRun | null => {
    const { local, asked, closed } = attemptOf(account);
    const login = authOf(account)?.login ?? null;
    const run = local && login?.id !== local.id && (connection.link() !== 'live' || !asked) ? local : login;
    return run && run.id !== closed ? run : null;
  };

  const coming = () => connection.link() === 'connecting' || connection.link() === 'stale';

  const sync = () => {
    const ready: string[] = [];
    for (const [account, attempt] of attempts) {
      if (attempt.waits && !coming()) {
        attempt.waits = false;
        if (connection.link() === 'live') ready.push(account);
        else attempt.problem = { id: null, text: NOT_STARTED };
      }
      const login = authOf(account)?.login;
      if (!login || login.id === attempt.closed) continue;
      if (loginLive(login)) attempt.seen = login.id;
      if (login.id === attempt.local?.id) attempt.local = null;
      if (attempt.sent && (login.id !== attempt.sent || login.state !== 'waiting')) attempt.sent = null;
    }
    tell();
    for (const account of ready) void open(account);
  };

  const phaseOf = (account: string, run: SignInRun | null): [SignInPhase, string | null] => {
    const { starting, waits, seen, sent, problem } = attemptOf(account);
    const auth = authOf(account);
    if ((starting || waits) && !loginLive(run)) return ['starting', null];
    if (run) {
      const mine = problem?.id === run.id ? problem.text : null;
      if (run.state === 'ok' && auth?.needsLogin) return ['idle', null];
      if (run.state === 'waiting') return sent === run.id ? ['checking', null] : ['waiting', mine];
      if (run.state === 'starting' || run.state === 'checking' || run.state === 'ok') return [run.state, null];
      if (problem?.id === null) return ['failed', problem.text];
      return ['failed', run.state === 'expired' ? EXPIRED : run.message || FAILED];
    }
    if (signedIn(auth)) return ['ok', null];
    if (problem) return ['failed', problem.text];
    return seen ? ['failed', STOPPED] : ['idle', null];
  };

  const refused = (reply: Reply<unknown> & { ok: false }, lost: string) => {
    if (reply.failure === 'unpaired') connection.retry();
    return reply.failure === 'lost' ? lost : reply.error;
  };

  const wait = (account: string) => {
    attempts.set(account, { ...attemptOf(account), waits: true, problem: null });
    if (!coming()) connection.retry();
    tell();
  };

  const start = async (account: string) => {
    if (attemptOf(account).starting) return;
    const attempt: Attempt = { starting: true, waits: false, local: null, asked: false, seen: null, closed: null, sent: null, problem: null };
    attempts.set(account, attempt);
    tell();
    const reply = await api.signInStart(account);
    attempt.starting = false;
    if (attempts.get(account) !== attempt) return;
    if (reply.ok) {
      attempt.local = reply.data.login;
      attempt.seen = reply.data.login.id;
      ports.after(LOCAL_MS, () => {
        if (attempts.get(account) !== attempt || !attempt.local) return;
        attempt.asked = true;
        if (connection.link() === 'live') connection.retry();
      });
    } else {
      attempt.problem = { id: null, text: refused(reply, NOT_STARTED) };
    }
    sync();
  };

  const sendOne = async (session: string, dismiss?: boolean): Promise<SendAgain> => {
    if (sending.has(session)) return { ok: true };
    sending.add(session);
    tell();
    const reply = await api.sendFailed(session, dismiss);
    sending.delete(session);
    tell();
    return reply.ok ? { ok: true } : { ok: false, error: refused(reply, NOT_CONFIRMED) };
  };

  const open = async (account: string) => {
    const run = runOf(account);
    if (loginLive(run) || (run?.state === 'ok' && !authOf(account)?.needsLogin) || (!run && signedIn(authOf(account)))) {
      attemptOf(account).problem = null;
      return sync();
    }
    if (connection.link() !== 'live') return wait(account);
    await start(account);
  };

  connection.subscribe(sync);

  return {
    of(account) {
      const auth = authOf(account);
      const run = runOf(account);
      const codex = auth?.provider === 'codex';
      const [phase, problem] = phaseOf(account, run);
      const live = loginLive(run);
      const waiting = auth?.retry ?? [];
      const view: SignInView = {
        codex,
        phase,
        url: live ? SHARED_CHAT.signInUrl(run?.url, codex) : '',
        deviceCode: (live && codex && run?.deviceCode) || null,
        endsAt: (live && run?.endsAt) || null,
        problem,
        waiting,
        sending: waiting.filter(session => sending.has(session)),
      };
      const key = JSON.stringify(view);
      const known = views.get(account);
      if (known?.key === key) return known.view;
      views.set(account, { key, view });
      return view;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    open,
    async code(account, text) {
      const attempt = attemptOf(account);
      const run = runOf(account);
      const code = text.trim();
      if (!code || run?.state !== 'waiting' || attempt.sent === run.id) return false;
      const wrong = SHARED_CHAT.codeProblem(code, run.url);
      attempt.problem = wrong ? { id: run.id, text: wrong } : null;
      if (!wrong) attempt.sent = run.id;
      tell();
      if (wrong) return false;
      const reply = await api.signInCode(account, run.id, code);
      if (reply.ok) return true;
      attempt.sent = null;
      attempt.problem = { id: run.id, text: refused(reply, NOT_ARRIVED) };
      tell();
      return false;
    },
    async cancel(account) {
      const attempt = attemptOf(account);
      const run = runOf(account);
      const reply = await api.signInCancel(account);
      if (attempts.get(account) !== attempt) return reply.ok;
      if (reply.ok) attempts.set(account, { ...attempt, starting: false, waits: false, local: null, seen: null, closed: run?.id ?? null, sent: null, problem: null });
      else attempt.problem = { id: run?.id ?? null, text: refused(reply, NOT_STARTED) };
      tell();
      return reply.ok;
    },
    async sendAgain(sessions) {
      const failed: string[] = [];
      const mine = round;
      for (const session of sessions) {
        if (round !== mine) break;
        const result = await sendOne(session);
        if (!result.ok) failed.push(result.error);
      }
      return failed[0] === undefined ? { ok: true } : { ok: false, error: failed[0] };
    },
    dismiss: session => sendOne(session, true),
    clear() {
      round++;
      attempts.clear();
      views.clear();
      sending.clear();
      tell();
    },
  };
}
