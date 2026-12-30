import { expect, test } from 'bun:test';
import type { Usage } from '../src/core/contract';
import { usageAt } from '../src/core/demo/usage';
import { clockText, dollars, outlookOf, spendOf } from '../src/core/usage';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = new Date(2026, 11, 30, 15, 0).getTime();

const days = Array.from({ length: 14 }, (_, i) => `2026-12-${17 + i}`);
const hours = Array.from({ length: 48 }, (_, i) => (i === 10 ? 9 : i === 33 ? 1.5 : i === 34 ? 2.5 : 0));
const usage: Usage = {
  days,
  total: { today: 0, yesterday: 0, week: 0 },
  personal: { series: [0, 0, 0, 0, 0, 0, 2, 10, 20, 0, 0, 0, 30, 4], hours },
  codex: { series: [...Array<number>(13).fill(0), 6], hours: Array<number>(48).fill(0) },
};

test('the spending of a week, with a column for each day and a part for each login', () => {
  const spend = spendOf(usage, ['personal', 'codex', 'gone'], 'week')!;
  expect(spend.columns.map(column => column.label)).toEqual(['Thu 24', 'Fri 25', 'Sat 26', 'Sun 27', 'Mon 28', 'Tue 29', 'Wed 30']);
  expect(spend.columns.at(-1)).toEqual({ label: 'Wed 30', total: 10, parts: [4, 6] });
  expect(spend.total).toBe(70);
  expect(spend.note).toBe('$10 a day');
  expect(spend.accounts).toEqual([{ id: 'personal', total: 64 }, { id: 'codex', total: 6 }]);
  expect(spendOf(usage, ['personal'], 'fortnight')!.columns).toHaveLength(14);
});

test('today by the hour, without the hours of yesterday, next to a usual day', () => {
  const spend = spendOf(usage, ['personal'], 'day')!;
  expect(spend.total).toBe(4);
  expect(spend.columns).toHaveLength(24);
  expect(spend.columns[9]).toEqual({ label: '09:00', total: 1.5, parts: [1.5] });
  expect(spend.note).toBe('usual day $16');
});

test('no spending from a server that sends none, or none for the logins', () => {
  expect(spendOf(undefined, ['personal'], 'week')).toBeNull();
  expect(spendOf({ days: [] }, ['personal'], 'week')).toBeNull();
  expect(spendOf(usage, ['other'], 'week')).toBeNull();
});

test('a limit that runs out before its reset says when', () => {
  const outlook = outlookOf({ pct: 60, resetsAt: now + 5 * DAY }, 'week', now, now);
  expect(outlook).toMatchObject({ words: 'Runs out Thu 23:00', early: true, reach: 100 });
  expect(outlook.mark).toBeCloseTo((2 / 7) * 100);
  expect(outlookOf({ pct: 70, resetsAt: now + HOUR }, 'session', now, now)).toMatchObject({ words: '~88% at reset', early: false });
  expect(outlookOf({ pct: 80, resetsAt: now + 2 * HOUR }, 'session', now, now)).toMatchObject({ words: 'Runs out 15:45', early: true });
  expect(outlookOf({ pct: 60, resetsAt: now + 5 * DAY }, 'week', now, now + 2 * DAY).words).toBe('Runs out any minute');
});

test('a limit that lasts says where it ends, and an unused, new or full one makes no guess', () => {
  expect(outlookOf({ pct: 30, resetsAt: now + 3.5 * DAY }, 'week', now, now)).toEqual({ words: '~60% at reset', early: false, mark: 50, reach: 60 });
  expect(outlookOf({ pct: 0, resetsAt: now + DAY }, 'week', now, now)).toEqual({ words: '', early: false, mark: null, reach: null });
  expect(outlookOf({ pct: 2, resetsAt: now + 7 * DAY - HOUR }, 'week', now, now)).toMatchObject({ words: '', reach: null });
  expect(outlookOf({ pct: 100, resetsAt: now + DAY }, 'week', now, now)).toEqual({ words: 'Used up', early: true, mark: null, reach: null });
});

test('short words for money and time', () => {
  expect([dollars(0), dollars(9.5), dollars(128.2)]).toEqual(['$0.00', '$9.50', '$128']);
  expect(clockText(now + 20 * 60_000, now)).toBe('15:20');
  expect(clockText(now + DAY, now)).toBe('Thu 15:00');
});

test('the demo has a limit that runs out and spending up to today', () => {
  const { limits, usage: spent } = usageAt(now);
  expect(outlookOf(limits!.personal!.weekly!, 'week', now, now).early).toBe(true);
  expect(spent!.days.at(-1)).toBe('2026-12-30');
  expect(spendOf(spent, ['personal'], 'day')!.total).toBeCloseTo(7.2);
});
