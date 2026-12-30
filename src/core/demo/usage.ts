import type { ClaudeOverview } from '../contract';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const SERIES = [6.2, 11.8, 9.4, 0, 3.1, 14.6, 12.2, 8.7, 10.9, 0, 5.3, 16.4, 13.8, 7.2];
const HOURS = [0.9, 2.1, 1.6, 0.4, 2.2];

const dayOf = (at: number) => {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-');
};

export function usageAt(now: number): Pick<ClaudeOverview, 'limits' | 'usage'> {
  const hours = Array<number>(48).fill(0);
  const hour = 24 + new Date(now).getHours();
  HOURS.forEach((cost, i) => (hours[Math.max(24, hour - i)]! += cost));
  return {
    limits: {
      personal: {
        plan: 'max',
        session: { pct: 38, resetsAt: now + 140 * MINUTE },
        weekly: { pct: 64, resetsAt: now + 3.2 * DAY },
        scoped: [],
        fetchedAt: now,
        error: null,
        stale: false,
      },
    },
    usage: {
      days: SERIES.map((_, i) => dayOf(now - (SERIES.length - 1 - i) * DAY)),
      personal: { series: SERIES, hours },
    },
  };
}
