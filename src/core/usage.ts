import type { AccountUsage, LimitWindow, Usage } from './contract';
import SHARED_CHAT from './shared-chat.cjs';

export type SpendRange = 'day' | 'week' | 'fortnight';

export interface SpendColumn {
  label: string;
  total: number;
  parts: number[];
}

export interface Spend {
  total: number;
  note: string;
  columns: SpendColumn[];
  accounts: { id: string; total: number }[];
}

export interface Outlook {
  words: string;
  early: boolean;
  mark: number | null;
  reach: number | null;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const A_DAY_OF_WORK = 1;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const two = (value: number) => String(value).padStart(2, '0');

export const dollars = (value: number): string => `$${value < 10 ? value.toFixed(2) : value.toFixed(0)}`;

export const dayName = (day: string): string => WEEKDAYS[new Date(`${day}T12:00`).getDay()]!;

export function clockText(at: number, now: number): string {
  const date = new Date(at);
  const clock = `${two(date.getHours())}:${two(date.getMinutes())}`;
  return date.toDateString() === new Date(now).toDateString() ? clock : `${WEEKDAYS[date.getDay()]} ${clock}`;
}

const accountUsage = (usage: Usage, id: string) => usage[id] as AccountUsage | undefined;

export function spendOf(usage: Usage | undefined, ids: string[], range: SpendRange): Spend | null {
  if (!usage?.days?.length) return null;
  const known = ids.filter(id => accountUsage(usage, id)?.series?.some(value => value > 0));
  if (known.length === 0) return null;
  const count = range === 'week' ? 7 : 14;
  const days = usage.days.slice(-count);
  const values = known.map(id => {
    const { series, hours } = accountUsage(usage, id)!;
    return range === 'day' ? Array.from({ length: 24 }, (_, i) => hours[24 + i] ?? 0) : series.slice(-count);
  });
  const labels = range === 'day' ? Array.from({ length: 24 }, (_, i) => `${two(i)}:00`) : days.map(day => `${dayName(day)} ${Number(day.slice(8))}`);
  const columns = labels.map((label, i) => {
    const parts = values.map(one => one[i] ?? 0);
    return { label, total: sum(parts), parts };
  });
  const total = sum(columns.map(column => column.total));
  const past = usage.days.slice(0, -1).map((_, i) => sum(known.map(id => accountUsage(usage, id)!.series[i] ?? 0))).slice(-7).filter(value => value > A_DAY_OF_WORK);
  const note = range !== 'day' ? `${dollars(total / days.length)} a day` : past.length > 0 ? `usual day ${dollars(sum(past) / past.length)}` : '';
  return { total, note, columns, accounts: known.map((id, i) => ({ id, total: sum(values[i]!) })) };
}

export function outlookOf(window: LimitWindow, kind: 'session' | 'week', asOf: number | null | undefined, now: number): Outlook {
  const pace = window.pct ? SHARED_CHAT.pace(window, SHARED_CHAT.PACE_LEN[kind], asOf, now) : null;
  const mark = pace ? pace.tick * 100 : null;
  if ((window.pct ?? 0) >= 100) return { words: 'Used up', early: true, mark: null, reach: null };
  if (pace?.atReset === undefined) return { words: '', early: false, mark, reach: null };
  if (pace.emptyAt === undefined) return { words: `~${Math.round(pace.atReset)}% at reset`, early: false, mark, reach: pace.atReset };
  return { words: pace.emptyAt <= now ? 'Runs out any minute' : `Runs out ${clockText(pace.emptyAt, now)}`, early: true, mark, reach: 100 };
}
