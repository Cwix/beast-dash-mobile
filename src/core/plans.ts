import type { Api, Reply } from './api';
import type { Connection, PlanDetail, PlanQuestion, PlanSummary, Ports, Session } from './contract';
import type { Outbox } from './outbox';

export const MAX_ANSWER = 2000;
export const ANSWER_HOLD_MS = 120000;

const LIST = '';
const QUESTION_MAX = 160;
const NOT_LIVE = 'No connection to the server';
const NOT_CONFIRMED = 'Not confirmed. Look in the chat before you send it again.';
const NOT_RECORDED = 'Sent, but the plan still waits for this answer. Look in the chat before you send it again.';

export type PlanAnswered = { ok: true } | { ok: false; error: string; unconfirmed?: boolean };

export interface PlansDeps {
  api: Pick<Api, 'plans' | 'plan' | 'planAnswer'>;
  connection: Pick<Connection, 'link' | 'sessions' | 'subscribe' | 'onPlan' | 'retry'>;
  outbox: Pick<Outbox, 'send' | 'discard' | 'draft' | 'setDraft'>;
  ports: Pick<Ports, 'now' | 'after'>;
}

export interface Plans {
  list(): PlanSummary[] | null;
  detail(id: string): PlanDetail | null;
  error(id?: string): string | null;
  subscribe(fn: () => void): () => void;
  open(id: string): void;
  close(id: string): void;
  refresh(): Promise<void>;
  answer(id: string, qid: string, text: string): Promise<PlanAnswered>;
  draft(id: string, qid: string): string;
  setDraft(id: string, qid: string, text: string): void;
  failure(id: string, qid: string): string | null;
  clear(): void;
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim();
const clipTo = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function answerMessage(topic: string, { id, q }: PlanQuestion, answer: string): string {
  return `Plan ${topic}, answer to ${id} ("${clipTo(oneLine(q), QUESTION_MAX)}"): ${answer} — record it with plan answer ${id} "<this answer>" --plan ${topic}, then carry on with the plan.`;
}

export function createPlans({ api, connection, outbox, ports }: PlansDeps): Plans {
  const listeners = new Set<() => void>();
  const opened = new Map<string, number>();
  const due = new Set<string>();
  const answers = new Map<string, Promise<PlanAnswered>>();
  const errors = new Map<string, string>();
  const taken = new Map<string, { id: string; qid: string; since: number; sent: boolean }>();
  const drafts = new Map<string, string>();
  const failures = new Map<string, string>();
  let loaded: PlanSummary[] | null = null;
  let details = new Map<string, PlanDetail>();
  let shown: { list: PlanSummary[] | null; details: Map<string, PlanDetail> } = { list: null, details };
  let running: Promise<void> | null = null;
  let lastLink = connection.link();

  const keyOf = (id: string, qid: string) => `${id} ${qid}`;
  const unanswered = <T extends PlanSummary>(plan: T): T => {
    const waiting = plan.waiting.filter(question => !answers.has(keyOf(plan.id, question.id)));
    return waiting.length === plan.waiting.length ? plan : { ...plan, waiting };
  };
  const changed = () => {
    shown = {
      list: loaded && loaded.map(unanswered),
      details: new Map([...details].map(([id, plan]) => [id, unanswered(plan)])),
    };
    for (const fn of [...listeners]) fn();
  };

  const settle = (plan: PlanSummary) => {
    for (const [key, { id, qid, since, sent }] of taken) {
      if (id !== plan.id) continue;
      const stillOpen = plan.waiting.some(question => question.id === qid);
      if (stillOpen && ports.now() - since < ANSWER_HOLD_MS) continue;
      taken.delete(key);
      answers.delete(key);
      if (stillOpen) {
        if (sent) failures.set(key, NOT_RECORDED);
        continue;
      }
      drafts.delete(key);
      failures.delete(key);
    }
  };

  const take = <T>(key: string, reply: Reply<T>, keep: (data: T) => void) => {
    if (reply.ok) {
      errors.delete(key);
      keep(reply.data);
    } else {
      errors.set(key, reply.error);
      if (reply.status === 404) details.delete(key);
      if (reply.failure === 'unpaired') connection.retry();
    }
    changed();
  };

  const run = async (own: Map<string, PlanDetail>) => {
    await Promise.resolve();
    for (const key of due) {
      if (own !== details || connection.link() !== 'live') break;
      due.delete(key);
      if (key === LIST) {
        const reply = await api.plans();
        if (own === details) {
          take(key, reply, data => {
            loaded = data.plans;
            data.plans.forEach(settle);
          });
        }
      } else {
        const reply = await api.plan(key);
        if (own === details) {
          take(key, reply, data => {
            own.set(key, data);
            settle(data);
          });
        }
      }
    }
    if (own === details) running = null;
  };

  const load = (...keys: string[]) => {
    for (const key of keys) due.add(key);
    running ??= run(details);
    return running;
  };

  const refresh = () => load(LIST, ...opened.keys());

  const onLink = () => {
    const link = connection.link();
    if (link === 'live' && lastLink !== 'live') void refresh();
    lastLink = link;
  };

  const chatOf = (plan: PlanSummary): Session | undefined =>
    plan.sessions
      .map(name => connection.sessions().find(session => session.name === name))
      .find(session => session?.claude?.mode === 'chat' && session.claude.state !== 'ended');

  const tell = async (session: string, text: string): Promise<PlanAnswered> => {
    const item = await outbox.send(session, text, 'now');
    if (item.state === 'unconfirmed') return { ok: false, error: NOT_CONFIRMED, unconfirmed: true };
    if (item.state !== 'failed') return { ok: true };
    outbox.discard(session, item.id);
    outbox.setDraft(session, `${outbox.draft(session)}\n`.replace(`${text}\n`, () => '').replace(/\n$/, ''));
    return { ok: false, error: item.error ?? NOT_LIVE };
  };

  const record = async (id: string, qid: string, text: string): Promise<PlanAnswered> => {
    const reply = await api.planAnswer(id, qid, text);
    if (reply.ok) return { ok: true };
    if (reply.failure === 'unpaired') connection.retry();
    else void load(LIST, ...(opened.has(id) ? [id] : []));
    return { ok: false, error: reply.error };
  };

  const submit = async (id: string, qid: string, typed: string): Promise<PlanAnswered> => {
    const key = keyOf(id, qid);
    const known = answers.get(key);
    if (known) return known;
    const plan = loaded?.find(one => one.id === id) ?? details.get(id);
    const question = plan?.waiting.find(one => one.id === qid);
    if (!plan || !question) return { ok: false, error: 'This question is not open any more' };
    const text = oneLine(typed);
    if (!text) return { ok: false, error: 'Write an answer first' };
    if (text.length > MAX_ANSWER) return { ok: false, error: `An answer can have ${MAX_ANSWER} characters at most` };
    if (connection.link() !== 'live') return { ok: false, error: NOT_LIVE };
    const session = chatOf(plan);
    if (session?.claude?.state === 'permission') return { ok: false, error: 'Claude is at a permission prompt, answer it first' };
    const sent = session && plan.topic ? tell(session.name, answerMessage(plan.topic, question, text)) : record(id, qid, text);
    answers.set(key, sent);
    changed();
    const result = await sent;
    if (answers.get(key) !== sent) return result;
    if (result.ok || result.unconfirmed) {
      taken.set(key, { id, qid, since: ports.now(), sent: result.ok });
      ports.after(ANSWER_HOLD_MS, () => void refresh());
    } else {
      answers.delete(key);
      changed();
    }
    return result;
  };

  connection.subscribe(onLink);
  connection.onPlan(({ id }) => void load(LIST, ...(opened.has(id) ? [id] : [])));
  if (lastLink === 'live') void refresh();

  return {
    list: () => shown.list,
    detail: id => shown.details.get(id) ?? null,
    error: (id = LIST) => errors.get(id) ?? null,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    open(id) {
      opened.set(id, (opened.get(id) ?? 0) + 1);
      if (connection.link() === 'live') void load(id);
    },
    close(id) {
      const left = (opened.get(id) ?? 0) - 1;
      if (left > 0) opened.set(id, left);
      else opened.delete(id);
    },
    refresh,
    async answer(id, qid, typed) {
      const key = keyOf(id, qid);
      const own = details;
      if (failures.delete(key)) changed();
      const result = await submit(id, qid, typed);
      if (own !== details) return result;
      if (result.ok) drafts.delete(key);
      else {
        failures.set(key, result.error);
        changed();
      }
      return result;
    },
    draft: (id, qid) => drafts.get(keyOf(id, qid)) ?? '',
    setDraft: (id, qid, text) => void drafts.set(keyOf(id, qid), text),
    failure: (id, qid) => failures.get(keyOf(id, qid)) ?? null,
    clear() {
      loaded = null;
      details = new Map();
      running = null;
      due.clear();
      errors.clear();
      answers.clear();
      taken.clear();
      drafts.clear();
      failures.clear();
      changed();
    },
  };
}
