import type { Api } from './api';
import type { Connection, Ports } from './contract';
import type { Outbox, WriteOutcome } from './outbox';

const NOT_LIVE = 'No connection to the server';
const OPEN_WAIT_MS = 30000;

export interface SideState {
  phase: 'none' | 'opening' | 'open' | 'gone';
  name: string | null;
  at: number | null;
  error: string | null;
  asked: string | null;
}

export interface SidesDeps {
  api: Pick<Api, 'sideOpen'>;
  connection: Pick<Connection, 'link' | 'sessions' | 'state' | 'subscribe' | 'retry'>;
  outbox: Pick<Outbox, 'send' | 'draft' | 'setDraft' | 'subscribe'>;
  stop(session: string): Promise<WriteOutcome>;
  forget(name: string): void;
  after: Ports['after'];
}

export interface Sides {
  of(parent: string): SideState;
  subscribe(fn: () => void): () => void;
  ask(parent: string, text: string): Promise<void>;
  discard(parent: string): Promise<void>;
  allowed(session: string): boolean;
  clear(): void;
}

interface Fork {
  questions: string[];
  dropped: boolean;
}

const NONE: SideState = { phase: 'none', name: null, at: null, error: null, asked: null };

export function createSides({ api, connection, outbox, stop, forget, after }: SidesDeps): Sides {
  const listeners = new Set<() => void>();
  const states = new Map<string, SideState>();
  const forks = new Map<string, Fork>();
  const stopping = new Map<string, Promise<WriteOutcome>>();
  const ended = new Map<string, number | null>();
  const born = new Map<string, number>();
  const dead = new Map<string, string>();
  const unwanted = new Set<string>();
  const overdue = new WeakSet<SideState>();

  const of = (parent: string) => states.get(parent) ?? NONE;
  const set = (parent: string, change: Partial<SideState>) => {
    states.set(parent, { ...of(parent), ...change });
    for (const fn of [...listeners]) fn();
  };

  const addDraft = (parent: string, text: string, first: boolean) => {
    const blank = `side:${parent}`;
    const parts = first ? [text, outbox.draft(blank)] : [outbox.draft(blank).trimEnd(), text];
    outbox.setDraft(blank, parts.filter(Boolean).join('\n\n'));
  };

  const rescue = (name: string) => {
    const parent = dead.get(name);
    if (parent === undefined || connection.sessions().some(session => session.name === name)) return;
    const text = outbox.draft(name);
    if (!text) return;
    outbox.setDraft(name, '');
    addDraft(parent, text, false);
  };

  const flush = (parent: string, name: string) => {
    const questions = forks.get(parent)?.questions.splice(0) ?? [];
    for (const question of questions) void outbox.send(name, question, 'now');
    return questions.length > 0;
  };

  const sync = () => {
    const state = connection.state();
    if (!state) return;
    const sides = state.runtime.sides ?? {};
    for (const [parent, { name, at }] of Object.entries(sides)) {
      if (unwanted.delete(parent)) void end(parent, name, at);
      const known = of(parent);
      if (forks.get(parent)?.dropped || (ended.has(name) && (ended.get(name) ?? at) === at)) continue;
      if (known.phase === 'open' && known.name === name && known.at === at) continue;
      if ((born.get(name) ?? at) !== at) forget(name);
      born.set(name, at);
      dead.delete(name);
      const sent = flush(parent, name) || known.phase === 'opening' || known.asked !== null;
      set(parent, { phase: 'open', name, at, ...(sent && { error: null, asked: null }) });
    }
    if (connection.link() !== 'live') return;
    for (const [parent, side] of states) {
      const { phase, name } = side;
      if (name === null || (phase !== 'open' && !overdue.has(side)) || Object.hasOwn(sides, parent)) continue;
      set(parent, { ...NONE, phase: 'gone' });
      dead.set(name, parent);
      rescue(name);
    }
    for (const name of ended.keys()) if (!Object.values(sides).some(side => side.name === name)) ended.delete(name);
  };

  const expire = (parent: string) => {
    after(OPEN_WAIT_MS, () => {
      if (!unwanted.has(parent)) return;
      if (connection.link() === 'live') unwanted.delete(parent);
      else expire(parent);
    });
  };

  const open = async (parent: string, fork: Fork) => {
    await stopping.get(parent);
    const reply = await api.sideOpen(parent);
    if (forks.get(parent) !== fork) return;
    if (reply.ok) {
      const { name } = reply.data;
      if (fork.dropped) {
        forks.delete(parent);
        return void end(parent, name, null);
      }
      if (ended.get(name) === null) ended.delete(name);
      if (of(parent).phase === 'opening') {
        set(parent, { name });
        const waiting = of(parent);
        after(OPEN_WAIT_MS, () => {
          overdue.add(waiting);
          sync();
        });
      }
      flush(parent, name);
      forks.delete(parent);
      return sync();
    }
    forks.delete(parent);
    if (reply.failure === 'unpaired') connection.retry();
    if (fork.dropped) {
      if (reply.failure !== 'lost') return;
      unwanted.add(parent);
      expire(parent);
      return sync();
    }
    if (of(parent).phase !== 'opening') return;
    const asked = fork.questions.join('\n\n');
    set(parent, { ...NONE, error: reply.error, asked });
    addDraft(parent, asked, true);
  };

  const end = async (parent: string, name: string, at: number | null) => {
    ended.set(name, at);
    const stopped = stop(name);
    stopping.set(parent, stopped);
    const outcome = await stopped;
    stopping.delete(parent);
    if (outcome.kind === 'ok') return;
    ended.delete(name);
    sync();
    if (of(parent).name === name) set(parent, { error: outcome.error });
  };

  connection.subscribe(sync);
  outbox.subscribe(rescue);
  sync();

  return {
    of,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    async ask(parent, typed) {
      const text = typed.trim();
      if (!text) return;
      const { name, phase } = of(parent);
      if (name) {
        if (phase === 'open') set(parent, { error: null, asked: null });
        await outbox.send(name, text, 'now');
        return;
      }
      const pending = forks.get(parent);
      if (!pending && connection.link() !== 'live') {
        set(parent, { ...NONE, error: NOT_LIVE, asked: text });
        return addDraft(parent, text, true);
      }
      unwanted.delete(parent);
      const fork = pending ?? { questions: [], dropped: false };
      if (!fork.questions.includes(text)) fork.questions.push(text);
      fork.dropped = false;
      set(parent, { ...NONE, phase: 'opening', asked: fork.questions.join('\n\n') });
      if (pending) return;
      forks.set(parent, fork);
      await open(parent, fork);
    },
    async discard(parent) {
      const { name, at } = of(parent);
      const fork = forks.get(parent);
      if (name) forks.delete(parent);
      else if (fork) Object.assign(fork, { questions: [], dropped: true });
      set(parent, NONE);
      if (!name) return;
      dead.set(name, parent);
      rescue(name);
      forget(name);
      await end(parent, name, at);
    },
    allowed(name) {
      const claude = connection.sessions().find(session => session.name === name)?.claude;
      if (!claude || claude.mode !== 'chat' || !claude.sessionId || claude.side) return false;
      return !connection.state()?.settings.accounts?.some(({ id, provider }) => id === claude.account && provider === 'codex');
    },
    clear() {
      states.clear();
      forks.clear();
      stopping.clear();
      ended.clear();
      born.clear();
      dead.clear();
      unwanted.clear();
      for (const fn of [...listeners]) fn();
    },
  };
}

export function quoteInto(outbox: Pick<Outbox, 'draft' | 'setDraft'>, parent: string, text: string): void {
  const quote = text.trim().split('\n').map(line => `> ${line}`).join('\n');
  outbox.setDraft(parent, `${[outbox.draft(parent).trimEnd(), quote].filter(Boolean).join('\n\n')}\n\n`);
}
