import { describe, expect, test } from 'bun:test';
import type { HttpRequest } from '../src/core/contract';
import { MAX_ANSWER, MAX_NOTE, REPORT_MS, REPORT_URL, sendReport, type Report } from '../src/core/report';

const report: Report = { reason: 'Offensive', note: '  rude  ', answer: 'The answer' };

const phone = (answer: () => Promise<number>) => {
  const requests: HttpRequest[] = [];
  const timers: { ms: number; fn: () => void; cancelled: boolean }[] = [];
  const ports = {
    async http(request: HttpRequest) {
      requests.push(request);
      return { status: await answer(), headers: {}, text: async () => '', stream: async function* () {} };
    },
    after(ms: number, fn: () => void) {
      const timer = { ms, fn, cancelled: false };
      timers.push(timer);
      return () => void (timer.cancelled = true);
    },
  };
  return { ports, requests, timers };
};

describe('a report about an answer', () => {
  test('goes to the developer with the reason, the note, the answer and the version, and no credentials', async () => {
    const { ports, requests, timers } = phone(async () => 204);
    await sendReport(ports, '1.2.3', report);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: 'POST', url: REPORT_URL, headers: { 'Content-Type': 'application/json' } });
    expect(Object.keys(requests[0]!.headers!)).toEqual(['Content-Type']);
    expect(JSON.parse(requests[0]!.body as string)).toEqual({ reason: 'Offensive', note: 'rude', answer: 'The answer', app: '1.2.3' });
    expect(timers.map(timer => timer.cancelled)).toEqual([true]);
  });

  test('cuts a long note and a long answer', async () => {
    const { ports, requests } = phone(async () => 204);
    await sendReport(ports, '1', { reason: 'Offensive', note: 'n'.repeat(MAX_NOTE + 5), answer: 'a'.repeat(MAX_ANSWER + 5) });
    const body = JSON.parse(requests[0]!.body as string);
    expect([body.note.length, body.answer.length]).toEqual([MAX_NOTE, MAX_ANSWER]);
  });

  test('says when it was not sent, not accepted or sent too often', async () => {
    expect(sendReport(phone(() => Promise.reject(new Error('offline'))).ports, '1', report)).rejects.toThrow('was not sent');
    expect(sendReport(phone(async () => 200).ports, '1', report)).rejects.toThrow('was not accepted');
    expect(sendReport(phone(async () => 429).ports, '1', report)).rejects.toThrow('Too many reports');
  });

  test('gives up when no answer comes', async () => {
    const { ports, requests, timers } = phone(() => new Promise(() => {}));
    const sending = sendReport(ports, '1', report);
    expect(timers[0]!.ms).toBe(REPORT_MS);
    timers[0]!.fn();
    expect(sending).rejects.toThrow('was not sent');
    expect(requests[0]!.signal!.aborted).toBe(true);
  });
});
