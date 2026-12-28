import type { PlanDetail, PlanGate, PlanSummary, PlanTaskBrief, PlanTaskStatus } from '../contract';
import { DEV_ROOT } from './data';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface SeedTask {
  id: string;
  title: string;
  status: PlanTaskStatus;
  model: string;
  body: string;
  started?: number;
  finished?: number;
  gate?: PlanGate;
}

interface SeedQuestion {
  id: string;
  q: string;
  detail: string;
  blocks: string[];
  asked: number;
}

export interface SeedPlan {
  project: string;
  topic: string;
  title: string;
  sessions: string[];
  created: number;
  mtime: number;
  preamble: string;
  nextNote: string;
  phases: { name: string; intro: string; tasks: SeedTask[] }[];
  waiting: SeedQuestion[];
}

const passed = (text: string): PlanGate => ({ ok: true, text });

export function seedPlans(now: number): SeedPlan[] {
  return [
    {
      project: 'recipe-box',
      topic: 'shopping-list',
      title: 'A shopping list from the recipes',
      sessions: ['claude-recipe-box'],
      created: now - 2 * DAY,
      mtime: now - 6 * 60_000,
      preamble: 'Pick recipes for the week and get **one list** with the amounts added up.',
      nextNote: 'Finish the sums, then the page.',
      phases: [
        {
          name: 'Amounts',
          intro: 'The numbers have to be right before there is a page.',
          tasks: [
            { id: 'T1', title: 'Scale a recipe by servings', status: 'done', model: 'Opus', started: now - 30 * HOUR, finished: now - 28 * HOUR, gate: passed('84 pass'), body: 'Round to a quarter.\n\n```ts\nMath.round(amount * 4) / 4\n```' },
            { id: 'T2', title: 'Add up the same ingredient', status: 'doing', model: 'Opus', started: now - 25 * 60_000, body: '- grams and kilograms together\n- spoons stay spoons' },
            { id: 'T3', title: 'Ingredients that are always at home', status: 'blocked', model: 'Sonnet', body: 'Salt, oil and the like. Waits for q1.' },
          ],
        },
        {
          name: 'Page',
          intro: '',
          tasks: [
            { id: 'T4', title: 'List with boxes to tick', status: 'todo', model: 'Sonnet', body: 'A ticked line moves to the end.' },
            { id: 'T5', title: 'Send the list to the phone', status: 'todo', model: 'Sonnet', body: 'A link that opens without signing in.' },
          ],
        },
      ],
      waiting: [
        { id: 'q1', q: 'Should salt and oil be on the list?', detail: 'They could be in a separate group at the end.', blocks: ['T3'], asked: now - 40 * 60_000 },
        { id: 'q2', q: 'What should a ticked line do?', detail: 'It could **move to the end** of the list, or stay in its place with a line through it.', blocks: ['T4'], asked: now - 35 * 60_000 },
        { id: 'q3', q: 'How long should the link to the list work?', detail: 'Suggested: **one week**. Anyone who has the link can open the list.', blocks: ['T5'], asked: now - 30 * 60_000 },
      ],
    },
    {
      project: 'todo-api',
      topic: 'reminders',
      title: 'Reminders by email',
      sessions: [],
      created: now - 4 * DAY,
      mtime: now - DAY,
      preamble: 'A task with a due date sends one email in the morning.',
      nextNote: 'Waits for an answer.',
      phases: [
        {
          name: 'Mail',
          intro: '',
          tasks: [
            { id: 'T1', title: 'Find the tasks that are due today', status: 'done', model: 'Sonnet', started: now - 3 * DAY, finished: now - 3 * DAY, gate: passed('31 pass'), body: 'One query, by the index on `due_on`.' },
            { id: 'T2', title: 'Send the email', status: 'blocked', model: 'Opus', body: 'Waits for q1.' },
          ],
        },
      ],
      waiting: [{ id: 'q1', q: 'At what time should the email go out?', detail: 'Suggested: **7:00** in the time zone of the user.', blocks: ['T2'], asked: now - DAY }],
    },
    {
      project: 'blog-theme',
      topic: 'dark-mode',
      title: 'Dark mode',
      sessions: [],
      created: now - 8 * DAY,
      mtime: now - 2 * DAY,
      preamble: 'The same theme with dark colors.',
      nextNote: '',
      phases: [
        {
          name: 'Colors',
          intro: '',
          tasks: [
            { id: 'T1', title: 'Colors as variables', status: 'done', model: 'Sonnet', started: now - 4 * DAY, finished: now - 3 * DAY, gate: passed('build is green'), body: 'No color is written twice.' },
            { id: 'T2', title: 'Links that are easy to read', status: 'done', model: 'Haiku', started: now - 2 * DAY, finished: now - 2 * DAY, gate: passed('contrast 7.4'), body: 'At least 4.5 to 1.' },
          ],
        },
      ],
      waiting: [],
    },
  ];
}

const iso = (at: number) => new Date(at).toISOString();
const briefOf = ({ id, title, status, model, gate }: SeedTask): PlanTaskBrief => ({ id, title, status, model, gate: gate ?? null });

export const planId = ({ project, topic }: SeedPlan) => `${project}/${topic}`;

export function detailOf(plan: SeedPlan): PlanDetail {
  const tasks = plan.phases.flatMap(phase => phase.tasks);
  const done = tasks.filter(task => task.status === 'done').length;
  const finished = done === tasks.length;
  const now = tasks.find(task => task.status === 'doing');
  const next = tasks.find(task => task.status === 'todo');
  const current = now ?? next ?? tasks.find(task => task.status !== 'done');
  const last = tasks.filter(task => task.finished && task.gate).sort((a, b) => a.finished! - b.finished!).at(-1);
  const phases = plan.phases.map(({ name, intro, tasks: own }, i) => ({
    n: i + 1,
    name,
    intro,
    done: own.filter(task => task.status === 'done').length,
    total: own.length,
    tasks: own.map(task => ({
      ...briefOf(task),
      body: task.body,
      by: plan.waiting.filter(question => question.blocks.includes(task.id)).map(question => question.id),
      started: task.started ? iso(task.started) : null,
      finished: task.finished ? iso(task.finished) : null,
    })),
  }));
  const at = phases.find(phase => phase.tasks.some(task => task.id === current?.id)) ?? phases.at(-1)!;
  return {
    id: planId(plan),
    repoDir: plan.project,
    projectId: plan.project,
    sessions: plan.sessions,
    offered: [],
    mtime: plan.mtime,
    topic: plan.topic,
    title: plan.title,
    repo: `${DEV_ROOT}/${plan.project}`,
    status: 'active',
    created: iso(plan.created),
    updated: iso(plan.mtime),
    archived: null,
    outcome: null,
    supersededBy: null,
    keepUntil: null,
    done,
    total: tasks.length,
    pct: Math.round((done / tasks.length) * 100),
    complete: finished,
    finished,
    finishedAt: finished && last ? iso(last.finished!) : null,
    phase: { n: at.n, of: phases.length, name: at.name, done: at.done, total: at.total },
    now: now ? { ...briefOf(now), since: now.started ? iso(now.started) : null } : null,
    next: next ? briefOf(next) : null,
    nextNote: plan.nextNote,
    waiting: plan.waiting.map(question => ({ ...question, asked: iso(question.asked) })),
    lastGate: last ? { ...last.gate!, task: last.id, at: iso(last.finished!) } : null,
    loose: null,
    preamble: plan.preamble,
    phases,
    sections: [],
  };
}

export function summaryOf(plan: SeedPlan): PlanSummary {
  const { preamble, phases, sections, ...summary } = detailOf(plan);
  return { ...summary, waiting: summary.waiting.map(({ detail, ...question }) => question) };
}
