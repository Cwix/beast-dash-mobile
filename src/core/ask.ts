import type {
  AnswerResult,
  Answers,
  Decision,
  Grant,
  Link,
  PendingAsk,
  PendingRequest,
  Ports,
  ProblemCard,
  Question,
  SecretCard,
} from './contract';
import type { Write } from './outbox';

export interface Pick {
  picked: string[];
  other: string;
}

export interface AskDraft {
  picks: Pick[];
  note: string;
}

export interface AsksOptions {
  ports: { now: Ports['now'] };
  write: Write;
  link(session: string): Link;
  onUnpaired?(): void;
}

export interface Asks {
  set(session: string, asks: PendingAsk[]): void;
  enabled(session: string, rid: string): boolean;
  answer(session: string, rid: string, decision: Decision, answers?: Answers, message?: string, scope?: 'session'): Promise<AnswerResult>;
  draft(session: string, rid: string): AskDraft;
  setDraft(session: string, rid: string, draft: AskDraft): void;
  subscribe(fn: (session: string) => void): () => void;
}

interface Card {
  ask: PendingAsk;
  sig: string;
  shownAt: number;
  phase: 'open' | 'answering' | 'answered';
  draft: AskDraft;
}

export const ASK_GAP_MS = 400;
export const ANSWER_MAX = 2000;

const ALREADY = 'Already answered';
const DENIED: Record<'permission' | 'question' | 'plan', string> = {
  permission: 'The user denied this.',
  question: 'The user dismissed the question without answering.',
  plan: 'The user wants to keep planning.',
};
const GONE = 'no such request';
const HIDDEN =
  /[\0-\x08\x0b-\x1f\x7f-\x9f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\u{e0000}-\u{e0fff}]/gu;

const textIn = (input: Record<string, unknown>, key: string) => {
  const value = input[key];
  return typeof value === 'string' ? value : '';
};

const NOT_SHOWN = '[the change is not shown]';

function wholeInput(tool: string, input: Record<string, unknown>): string {
  const file = textIn(input, 'file_path') || textIn(input, 'notebook_path');
  switch (tool) {
    case 'Bash':
    case 'PowerShell': {
      const command = textIn(input, 'command');
      return command && input.dangerouslyDisableSandbox ? `${command}\n[outside the sandbox]` : command;
    }
    case 'Read':
      return file && `Read ${file}`;
    case 'Write':
      return file && `Write ${file}\n${typeof input.content === 'string' ? input.content : NOT_SHOWN}`;
    case 'Edit': {
      if (Array.isArray(input.changes)) {
        return input.changes
          .map((change: { path?: unknown; diff?: unknown } | null) => `Edit ${change?.path ?? '?'}\n${change?.diff ?? NOT_SHOWN}`)
          .join('\n\n');
      }
      const what = typeof input.new_string === 'string' ? `replace:\n${textIn(input, 'old_string')}\nwith:\n${input.new_string}` : NOT_SHOWN;
      return file && `Edit ${file}${input.replace_all ? ' (every match)' : ''}\n${what}`;
    }
    case 'WebFetch':
      return textIn(input, 'url');
    case 'WebSearch':
      return textIn(input, 'query');
    default:
      return '';
  }
}

const visible = (text: string) => text.replace(HIDDEN, char => `\\u${(char.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`);

export function commandOf(tool: string, input: Record<string, unknown>): string {
  const whole = wholeInput(tool, input) || (Object.keys(input).length ? `${tool} ${JSON.stringify(input, null, 1)}` : tool);
  return visible(whole.replace(/\r\n/g, '\n')).replace(/\n(?:[^\S\n]*\n){3,}/g, gap => `\n[${gap.split('\n').length - 2} empty lines]\n`);
}

const grantLines = (grant: Grant[]) =>
  grant.flatMap(update =>
    update.type === 'addRules' ? update.rules.map(rule => (rule.ruleContent ? `${rule.toolName}(${rule.ruleContent})` : `every ${rule.toolName} call`))
    : update.type === 'addDirectories' ? update.directories.map(folder => `files in ${folder}`)
    : ['file edits and simple file commands (mkdir, touch, mv, cp, rm) in the folders of this chat']);

export const piecesOf = (text: string): string[] =>
  (text.match(/[^]{1,2000}(?:\n|$)|[^]{2000}/gu) ?? []).map(piece => piece.replace(/\n$/, ''));

export function askOf(request: PendingRequest): PendingAsk {
  const { rid, at } = request;
  const input = request.input ?? {};
  const tool = request.tool || 'a tool';
  const questions = (request.questions ?? []).map(question => ({ ...question, options: question.options ?? [] }));
  if (request.kind === 'question' && questions.length) {
    return { kind: 'question', rid, at, what: request.what ?? '', questions, ...(request.async ? { async: true } : {}) };
  }
  if (request.kind === 'question' && tool === 'ExitPlanMode') {
    return { kind: 'plan', rid, at, what: request.what ?? '', plan: textIn(input, 'plan').trim() };
  }
  const reason = [textIn(input, 'description'), request.reason ?? ''].filter(Boolean).join('\n');
  const what = request.input ? commandOf(tool, input) : request.what || tool;
  return { kind: 'permission', rid, at, what, tool, input, reason: reason || null, ...(request.grant ? { grant: grantLines(request.grant).map(visible) } : {}) };
}

function whereOf(card: SecretCard): string | null {
  if (card.kind === 'sudo') return card.cwd ? `Runs in ${card.cwd}` : null;
  if (!card.file) return null;
  return `Saved to ${card.file}${card.keep ? ', and kept so you are not asked again' : ''}`;
}

export function asksOf(
  session: string,
  pending: PendingRequest[],
  secrets: SecretCard[] = [],
  problems: ProblemCard[] = [],
): PendingAsk[] {
  return [
    ...pending.map(askOf),
    ...secrets
      .filter(card => card.session === session)
      .map((card): PendingAsk => ({
        kind: 'secret',
        sudo: card.kind === 'sudo',
        note: card.note || null,
        command: card.command ? commandOf('Bash', { command: card.command }) : null,
        where: whereOf(card),
        rid: `s:${card.id}`,
        at: card.at,
        what: card.kind === 'sudo' ? 'Claude needs your sudo password' : `Claude needs ${card.name || 'a secret'}`,
      })),
    ...problems
      .filter(card => card.session === session && !card.seen)
      .map((card): PendingAsk => ({ kind: 'problem', rid: `p:${card.id}`, at: card.at, what: card.text })),
  ].sort((a, b) => a.at - b.at);
}

const emptyPick: Pick = { picked: [], other: '' };

export const answersInstantly = (questions: Question[]) => questions.length === 1 && !questions[0]?.multiSelect;

export function togglePick(question: Question, pick: Pick = emptyPick, label: string): Pick {
  if (pick.picked.includes(label)) return { ...pick, picked: pick.picked.filter(other => other !== label) };
  return { ...pick, picked: question.multiSelect ? [...pick.picked, label] : [label] };
}

export function answersOf(questions: Question[], picks: Pick[]): Answers {
  return Object.fromEntries(
    questions.map((question, i) => {
      const { picked, other } = picks[i] ?? emptyPick;
      const inOrder = question.options.map(option => option.label).filter(label => picked.includes(label));
      return [question.question, [...inOrder, other.trim()].filter(Boolean).join(', ')];
    }),
  );
}

export const answersReady = (questions: Question[], answers: Answers) =>
  questions.every(question => (answers[question.question] ?? '').trim() !== '');

function problemWith(ask: PendingAsk, decision: Decision, answers: Answers | undefined, message: string): string | null {
  if (ask.kind === 'problem') return 'Open it in the browser';
  if (ask.kind === 'secret') return decision === 'allow' && !message ? 'Type a value first' : null;
  if (message.length > ANSWER_MAX) return `The message is too long (${ANSWER_MAX} characters max)`;
  if (ask.kind !== 'question' || decision === 'deny') return null;
  if (!answersReady(ask.questions, answers ?? {})) return 'Answer every question first';
  if (Object.values(answers ?? {}).some(answer => answer.length > ANSWER_MAX)) return `An answer is too long (${ANSWER_MAX} characters max)`;
  return null;
}

export function createAsks({ ports, write, link, onUnpaired }: AsksOptions): Asks {
  const cards = new Map<string, Map<string, Card>>();
  const listeners = new Set<(session: string) => void>();

  const cardOf = (session: string, rid: string) => cards.get(session)?.get(rid);
  const changed = (session: string) => {
    for (const fn of [...listeners]) fn(session);
  };

  return {
    set(session, asks) {
      const before = cards.get(session);
      const after = new Map<string, Card>();
      for (const ask of asks) {
        const known = before?.get(ask.rid);
        const sig = JSON.stringify(ask);
        const same = known?.sig === sig ? known : null;
        after.set(ask.rid, same ?? { ask, sig, shownAt: ports.now(), phase: 'open', draft: { picks: [], note: '' } });
      }
      cards.set(session, after);
    },

    enabled(session, rid) {
      const card = cardOf(session, rid);
      return !!card && card.phase === 'open' && link(session) === 'live';
    },

    async answer(session, rid, decision, answers, message, scope) {
      const card = cardOf(session, rid);
      if (!card) return { ok: false, reason: 'gone', error: 'This request is not open any more' };
      if (card.phase !== 'open') return { ok: false, reason: 'already-answered', error: ALREADY };
      const { ask } = card;
      const now = link(session);
      if (now === 'unpaired') return { ok: false, reason: 'unpaired', error: 'This phone is not paired any more' };
      if (now !== 'live') return { ok: false, reason: 'not-live', error: 'Still connecting, try again in a moment' };
      const shownFor = ports.now() - card.shownAt;
      if (shownFor >= 0 && shownFor < ASK_GAP_MS) return { ok: false, reason: 'refused', error: 'The request has just changed, read it first' };
      const note = (ask.kind === 'secret' ? message : message?.trim()) ?? '';
      const problem = problemWith(ask, decision, answers, note);
      if (problem) return { ok: false, reason: 'refused', error: problem };

      card.phase = 'answering';
      changed(session);
      const outcome = ask.kind === 'secret' ? await write(`secret/${rid.slice(2)}/${decision === 'allow' ? 'answer' : 'decline'}`, decision === 'allow' ? { value: note } : {}) : await write('hl-answer', {
        session,
        rid,
        decision,
        ...(decision === 'allow' && ask.kind === 'question' ? { answers } : {}),
        ...(decision === 'deny' ? { message: note || DENIED[ask.kind as keyof typeof DENIED] } : {}),
        ...(decision === 'allow' && scope ? { scope } : {}),
      });
      const already = outcome.kind === 'refused' && (ask.kind === 'secret' ? outcome.status === 404 || outcome.status === 409 : outcome.status === 409 && outcome.error === GONE);
      card.phase = outcome.kind === 'ok' || already ? 'answered' : 'open';
      changed(session);
      if (outcome.kind === 'ok') return { ok: true };
      if (outcome.kind === 'unpaired') onUnpaired?.();
      return { ok: false, reason: already ? 'already-answered' : outcome.kind, error: already ? ALREADY : outcome.error };
    },

    draft: (session, rid) => cardOf(session, rid)?.draft ?? { picks: [], note: '' },

    setDraft(session, rid, draft) {
      const card = cardOf(session, rid);
      if (!card) return;
      card.draft = draft;
      changed(session);
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
