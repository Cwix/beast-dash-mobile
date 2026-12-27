import type { Api } from './api';
import type { Connection } from './contract';
import type { Outbox, WriteOutcome } from './outbox';

const NOT_LIVE = 'No connection to the server';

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
  send: Outbox['send'];
  stop(session: string): Promise<WriteOutcome>;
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

export function createSides({ api, connection, send, stop }: SidesDeps): Sides {
  const listeners = new Set<() => void>();
  const states = new Map<string, SideState>();
  const forks = new Map<string, Fork>();
  const stopping = new Map<string, Promise<WriteOutcome>>();
  const ended = new Set<string>();

  const of = (parent: string) => states.get(parent) ?? NONE;
  const set = (parent: string, change: Partial<SideState>) => {
    states.set(parent, { ...of(parent), ...change });
    for (const fn of [...listeners]) fn();
  };

  const flush = (parent: string, name: string) => {
    const questions = forks.get(parent)?.questions.splice(0) ?? [];
    for (const question of questions) void send(name, question, 'now');
    return questions.length > 0;
  };

  const sync = () => {
    const state = connection.state();
    if (!state) return;
    const sides = state.runtime.sides ?? {};
    for (const [parent, { name, at }] of Object.entries(sides)) {
      const known = of(parent);
      if (ended.has(name) || forks.get(parent)?.dropped) continue;
      if (known.phase === 'open' && known.name === name && known.at === at) continue;
      const sent = flush(parent, name) || known.phase === 'opening';
      set(parent, { phase: 'open', name, at, ...(sent && { error: null, asked: null }) });
    }
    if (connection.link() !== 'live') return;
    for (const [parent, { phase }] of states) if (phase === 'open' && !Object.hasOwn(sides, parent)) set(parent, { ...NONE, phase: 'gone' });
    for (const name of ended) if (!Object.values(sides).some(side => side.name === name)) ended.delete(name);
  };

  const open = async (parent: string, fork: Fork) => {
    await stopping.get(parent);
    const reply = await api.sideOpen(parent);
    if (forks.get(parent) !== fork) return;
    if (reply.ok) {
      const { name } = reply.data;
      if (fork.dropped) {
        forks.delete(parent);
        return void end(parent, name);
      }
      if (of(parent).phase === 'opening') set(parent, { name });
      flush(parent, name);
      forks.delete(parent);
      return sync();
    }
    forks.delete(parent);
    if (reply.failure === 'unpaired') connection.retry();
    if (!fork.dropped && of(parent).phase === 'opening') set(parent, { ...NONE, error: reply.error, asked: fork.questions.join('\n\n') });
  };

  const end = async (parent: string, name: string) => {
    ended.add(name);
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
        await send(name, text, 'now');
        return;
      }
      const pending = forks.get(parent);
      if (!pending && connection.link() !== 'live') return set(parent, { ...NONE, error: NOT_LIVE, asked: text });
      const fork = pending ?? { questions: [], dropped: false };
      if (!fork.questions.includes(text)) fork.questions.push(text);
      fork.dropped = false;
      set(parent, { ...NONE, phase: 'opening', asked: fork.questions.join('\n\n') });
      if (pending) return;
      forks.set(parent, fork);
      await open(parent, fork);
    },
    async discard(parent) {
      const { name } = of(parent);
      const fork = forks.get(parent);
      if (name) forks.delete(parent);
      else if (fork) Object.assign(fork, { questions: [], dropped: true });
      set(parent, NONE);
      if (name) await end(parent, name);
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
      for (const fn of [...listeners]) fn();
    },
  };
}

export function quoteInto(outbox: Pick<Outbox, 'draft' | 'setDraft'>, parent: string, text: string): void {
  const quote = text.trim().split('\n').map(line => `> ${line}`).join('\n');
  outbox.setDraft(parent, `${[outbox.draft(parent).trimEnd(), quote].filter(Boolean).join('\n\n')}\n\n`);
}
