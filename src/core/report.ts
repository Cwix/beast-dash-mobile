import type { Ports } from './contract';

export const REPORT_URL = 'https://beastcode.farmablaz.com/report';
export const REPORT_REASONS = ['Offensive', 'Harmful or dangerous', 'Something else'] as const;
export const MAX_ANSWER = 4000;
export const MAX_NOTE = 1000;
export const REPORT_MS = 20_000;

export interface Report {
  reason: (typeof REPORT_REASONS)[number];
  note: string;
  answer: string;
}

export async function sendReport(ports: Pick<Ports, 'http' | 'after'>, app: string, { reason, note, answer }: Report): Promise<void> {
  const abort = new AbortController();
  let cancel = () => {};
  const late = new Promise<null>(resolve => {
    cancel = ports.after(REPORT_MS, () => {
      resolve(null);
      abort.abort();
    });
  });
  const body = JSON.stringify({ reason, note: note.trim().slice(0, MAX_NOTE), answer: answer.slice(0, MAX_ANSWER), app });
  const sent = ports.http({ method: 'POST', url: REPORT_URL, headers: { 'Content-Type': 'application/json' }, body, signal: abort.signal }).catch(() => null);
  const response = await Promise.race([sent, late]);
  cancel();
  if (response === null) throw new Error('The report was not sent. Check the connection and try again.');
  if (response.status === 429) throw new Error('Too many reports at once. Try again in a minute.');
  if (response.status !== 204) throw new Error('The report was not accepted. Try again later.');
}
