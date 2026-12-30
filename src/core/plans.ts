import type { Api, Reply } from './api';
import type { Connection, DashState, Link, OutboxItem, PlanDetail, PlanQuestion, PlanSummary, Ports, SendMode, Session } from './contract';
import { menuWrite } from './newchat';
import type { Outbox, Write, WriteResult } from './outbox';
import SHARED_CHAT from './shared-chat.cjs';

export const MAX_ANSWER = 2000;
export const ANSWER_HOLD_MS = 120000;
export const QUEUE_HOLD_MS = 1800000;

const LIST = '';
const DRAFTS_KEY = 'plans.answers';
const PLACES_KEY = 'plans.places';
const RECORD = 'Record each answer above with plan answer <qN> "<that answer>" --plan <its plan>, then carry on with the plan.';
const NOT_LIVE = 'No connection to the server';
const NOT_CONFIRMED = 'Not confirmed. Look in the chat before you send it again.';
const NOT_TOLD = 'Claude could not be told. The plan stops when this turn ends.';
const NOT_RECORDED = 'Sent, but the plan still waits for this answer. Look in the chat before you send it again.';

export type PlanAnswered = { ok: true } | { ok: false; error: string };
export type PlanMoved = { ok: true; id: string } | { ok: false; error: string };
export type PlanTurned = { ok: true; note: string | null } | { ok: false; error: string };

export interface PlansDeps {
  api: Pick<Api, 'plans' | 'plan' | 'planAnswer' | 'planAuto' | 'planArchive' | 'planRestore'>;
  connection: Pick<Connection, 'link' | 'sessions' | 'subscribe' | 'onPlan' | 'retry'>;
  ports: Pick<Ports, 'now' | 'after' | 'kv'>;
}

export interface Plans {
  list(): PlanSummary[] | null;
  detail(id: string): PlanDetail | null;
  error(id?: string): string | null;
  subscribe(fn: () => void): () => void;
  open(id: string): void;
  close(id: string): void;
  refresh(): Promise<void>;
  chatOf(id: string, from?: string): string | null;
  answered(id: string): number;
  save(id: string): Promise<PlanAnswered>;
  send(session: string, text: string, deliver: (message: string) => Promise<OutboxItem>): Promise<OutboxItem>;
  auto(session: string, topic: string, on: boolean): Promise<PlanTurned>;
  archive(id: string): Promise<PlanMoved>;
  unarchive(archivedId: string): Promise<PlanMoved>;
  discard(id: string): void;
  draft(id: string, qid: string): string;
  setDraft(id: string, qid: string, text: string): void;
  failure(id: string, qid: string): string | null;
  clear(): void;
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim();
const isCommand = (text: string) => /^\s*(?:!|\/[\w:-]+(?:\s|$))/.test(text);

export const planOf = (plans: PlanSummary[] | null, session: string): PlanSummary | undefined => plans?.find(plan => !plan.archived && plan.sessions.includes(session));

const withNote = (text: string, note: string) => (oneLine(note) ? `${text} Note: ${oneLine(note)}` : text);

export const makePlanMessage = (note: string): string => withNote(SHARED_CHAT.MAKE_PLAN, note);

export const updatePlanMessage = (topic: string, note: string): string => withNote(SHARED_CHAT.planUpdate(topic), note);

export async function updatePlan(outbox: Pick<Outbox, 'send' | 'draft' | 'setDraft'>, session: string, topic: string, note: string, mode: SendMode): Promise<PlanTurned> {
  const item = await outbox.send(session, updatePlanMessage(topic, note), mode);
  if (item.state !== 'failed') return { ok: true, note: item.state === 'unconfirmed' ? NOT_CONFIRMED : null };
  outbox.setDraft(session, `\n${outbox.draft(session)}\n`.replace(`\n${item.text}\n`, () => '\n').slice(1, -1));
  return { ok: false, error: item.error ?? 'Not sent' };
}

export const continuePlan = (write: Write, link: Link, session: string, topic: string, msgId: string): Promise<WriteResult> =>
  menuWrite(write, link, 'schedule', { session, prompts: ['/clear', SHARED_CHAT.planContinue(topic)], whenFree: true, msgId });

export const liveChatsOf = (plan: PlanSummary, sessions: Session[]): Session[] =>
  plan.sessions.flatMap(name => sessions.filter(session => session.name === name && session.claude?.mode === 'chat' && session.claude.state !== 'ended'));

export function planRunOf(state: DashState | null, sessions: Session[], plan: PlanSummary | null | undefined, name: string, busy = false) {
  const claude = sessions.find(session => session.name === name)?.claude;
  const auto = state?.claude?.planAuto?.[name] ?? null;
  const jobs = state?.claude?.schedule;
  return {
    ...SHARED_CHAT.planRun({ plan, name, claude, auto, jobs, busy }),
    auto,
    claude,
    clearing: SHARED_CHAT.planClearing(jobs, name) !== null,
    possible: !!plan && SHARED_CHAT.planRunsIn(plan, name, claude),
  };
}

export function answersMessage(topic: string, answers: { question: PlanQuestion; text: string }[], text: string): string {
  return [...answers.flatMap(one => [`> Plan ${topic}, ${one.question.id}: ${oneLine(one.question.q)}`, one.text]), RECORD, text.trim()].filter(Boolean).join('\n\n');
}

export function createPlans({ api, connection, ports }: PlansDeps): Plans {
  const listeners = new Set<() => void>();
  const opened = new Map<string, number>();
  const due = new Set<string>();
  const answers = new Set<string>();
  const errors = new Map<string, string>();
  const taken = new Map<string, { id: string; qid: string; until: number; sent: boolean }>();
  const drafts = new Map<string, string>();
  const failures = new Map<string, string>();
  const archived = new Map<string, { id: string; mtime: number }>();
  const places = new Map<string, { was: number; now: number | null }>();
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
  const keep = () => {
    if (drafts.size) ports.kv.set(DRAFTS_KEY, JSON.stringify([...drafts]));
    else ports.kv.remove(DRAFTS_KEY);
  };
  const keepPlaces = () => {
    if (places.size) ports.kv.set(PLACES_KEY, JSON.stringify([...places]));
    else ports.kv.remove(PLACES_KEY);
  };
  const inPlace = (plans: PlanSummary[]) => {
    if (!places.size) return plans;
    const at = ({ id, mtime }: PlanSummary) => places.get(id)?.was ?? mtime;
    return [...plans].sort((a, b) => Number(Boolean(a.archived)) - Number(Boolean(b.archived)) || at(b) - at(a));
  };
  const settlePlaces = (plans: PlanSummary[]) => {
    for (const { id, mtime } of plans) {
      const place = places.get(id);
      if (place && place.now !== null && place.now !== mtime) places.delete(id);
    }
    keepPlaces();
  };
  const restore = () => {
    places.clear();
    try {
      for (const [id, place] of JSON.parse(ports.kv.get(PLACES_KEY) ?? '[]') as [string, { was: number; now: number | null }][]) places.set(id, place);
    } catch {
      ports.kv.remove(PLACES_KEY);
    }
    drafts.clear();
    try {
      for (const [key, text] of JSON.parse(ports.kv.get(DRAFTS_KEY) ?? '[]') as [string, string][]) drafts.set(key, text);
    } catch {
      ports.kv.remove(DRAFTS_KEY);
    }
  };
  const changed = () => {
    shown = {
      list: loaded && inPlace(loaded).map(unanswered),
      details: new Map([...details].map(([id, plan]) => [id, unanswered(plan)])),
    };
    for (const fn of [...listeners]) fn();
  };

  const settle = (plan: PlanSummary) => {
    for (const [key, { id, qid, until, sent }] of taken) {
      if (id !== plan.id) continue;
      const stillOpen = plan.waiting.some(question => question.id === qid);
      if (stillOpen && ports.now() < until) continue;
      taken.delete(key);
      answers.delete(key);
      if (stillOpen) {
        if (sent) failures.set(key, NOT_RECORDED);
        continue;
      }
      drafts.delete(key);
      failures.delete(key);
    }
    for (const key of [...drafts.keys()]) {
      if (key.startsWith(`${plan.id} `) && !plan.waiting.some(question => keyOf(plan.id, question.id) === key)) drafts.delete(key);
    }
    keep();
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
            settlePlaces(data.plans);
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

  const chatOf = (plan: PlanSummary, from?: string): Session | undefined => {
    const live = liveChatsOf(plan, connection.sessions());
    return live.find(session => session.name === from) ?? live[0];
  };

  const known = (id: string): PlanSummary | null => shown.list?.find(one => one.id === id) ?? shown.details.get(id) ?? null;

  const typed = (plan: PlanSummary) =>
    plan.waiting
      .map(question => ({ question, key: keyOf(plan.id, question.id), text: oneLine(drafts.get(keyOf(plan.id, question.id)) ?? '') }))
      .filter(one => one.text && one.text.length <= MAX_ANSWER);

  const hold = (plan: PlanSummary, qid: string, key: string, sent: boolean, ms: number) => {
    taken.set(key, { id: plan.id, qid, until: ports.now() + ms, sent });
    if (sent) drafts.delete(key);
    else failures.set(key, NOT_CONFIRMED);
  };

  const save = async (id: string): Promise<PlanAnswered> => {
    const plan = known(id);
    const own = details;
    const included = plan ? typed(plan) : [];
    if (!plan || !included.length) return { ok: false, error: 'Write an answer first' };
    if (connection.link() !== 'live') return { ok: false, error: NOT_LIVE };
    for (const { key } of included) {
      answers.add(key);
      failures.delete(key);
    }
    changed();
    let result: PlanAnswered = { ok: true };
    for (const { question, key, text } of included) {
      const reply = await api.planAnswer(id, question.id, text);
      if (own !== details) return result;
      if (reply.ok) {
        hold(plan, question.id, key, true, ANSWER_HOLD_MS);
        continue;
      }
      if (reply.failure === 'unpaired') connection.retry();
      answers.delete(key);
      failures.set(key, reply.error);
      result = { ok: false, error: reply.error };
    }
    keep();
    changed();
    ports.after(ANSWER_HOLD_MS, () => void refresh());
    if (!result.ok) void refresh();
    return result;
  };

  const send = async (session: string, text: string, deliver: (message: string) => Promise<OutboxItem>): Promise<OutboxItem> => {
    const plan = planOf(shown.list, session);
    const own = details;
    const included = plan?.topic && !isCommand(text) ? typed(plan) : [];
    if (!plan?.topic || !included.length) return deliver(text);
    for (const { key } of included) {
      answers.add(key);
      failures.delete(key);
    }
    changed();
    const free = () => {
      if (own !== details) return;
      for (const { key } of included) answers.delete(key);
      changed();
    };
    try {
      const item = await deliver(answersMessage(plan.topic, included, text));
      if (own !== details) return item;
      if (item.state === 'failed') {
        free();
        return item;
      }
      const ms = item.mode === 'queue' ? QUEUE_HOLD_MS : ANSWER_HOLD_MS;
      for (const { question, key } of included) hold(plan, question.id, key, item.state !== 'unconfirmed', ms);
      keep();
      changed();
      ports.after(ms, () => void refresh());
      return item;
    } catch (failure) {
      free();
      throw failure;
    }
  };

  const move = async (call: (id: string) => Promise<Reply<{ id: string }>>, id: string): Promise<PlanMoved> => {
    if (connection.link() !== 'live') return { ok: false, error: NOT_LIVE };
    const own = details;
    const reply = await call(id);
    if (own === details) {
      if (!reply.ok && reply.failure === 'unpaired') connection.retry();
      await load(LIST);
    }
    return reply.ok ? { ok: true, id: reply.data.id } : { ok: false, error: reply.error };
  };

  const auto = async (session: string, topic: string, on: boolean): Promise<PlanTurned> => {
    if (connection.link() !== 'live') return { ok: false, error: NOT_LIVE };
    const own = details;
    const reply = await api.planAuto(session, topic, on);
    if (reply.ok) return { ok: true, note: reply.data.told === false ? NOT_TOLD : null };
    if (own === details && reply.failure === 'unpaired') connection.retry();
    return { ok: false, error: reply.error };
  };

  const archive = async (id: string): Promise<PlanMoved> => {
    const mtime = places.get(id)?.was ?? known(id)?.mtime;
    const own = details;
    const result = await move(api.planArchive, id);
    if (own === details && result.ok && mtime !== undefined) archived.set(result.id, { id, mtime });
    return result;
  };

  const unarchive = async (archivedId: string): Promise<PlanMoved> => {
    const from = archived.get(archivedId);
    const own = details;
    if (from) places.set(from.id, { was: from.mtime, now: null });
    const result = await move(api.planRestore, archivedId);
    if (!from || own !== details) return result;
    const plan = loaded?.find(one => one.id === from.id);
    if (result.ok && plan) places.set(from.id, { was: from.mtime, now: plan.mtime });
    else places.delete(from.id);
    keepPlaces();
    return result;
  };

  restore();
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
    chatOf(id, from) {
      const plan = known(id);
      return (plan?.topic && chatOf(plan, from)?.name) || null;
    },
    answered(id) {
      const plan = known(id);
      return plan ? typed(plan).length : 0;
    },
    save,
    send,
    auto,
    archive,
    unarchive,
    discard(id) {
      const plan = known(id);
      for (const { key } of plan ? typed(plan) : []) drafts.delete(key);
      keep();
      changed();
    },
    draft: (id, qid) => drafts.get(keyOf(id, qid)) ?? '',
    setDraft(id, qid, text) {
      const key = keyOf(id, qid);
      if (text) drafts.set(key, text);
      else drafts.delete(key);
      keep();
      for (const fn of [...listeners]) fn();
    },
    failure: (id, qid) => failures.get(keyOf(id, qid)) ?? null,
    clear() {
      loaded = null;
      details = new Map();
      running = null;
      due.clear();
      errors.clear();
      answers.clear();
      taken.clear();
      archived.clear();
      restore();
      failures.clear();
      changed();
    },
  };
}
