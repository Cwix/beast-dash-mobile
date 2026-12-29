import { describe, expect, test } from 'bun:test';
import { canCompact, ctxLevel, ctxMark, ctxPct, ctxText, fmtTok, sendSlash, slashOff } from '../src/core/context';
import type { ClaudeInfo } from '../src/core/contract';
import type { Write, WriteOutcome } from '../src/core/outbox';

const claude = (more: Partial<ClaudeInfo>): ClaudeInfo => ({ state: 'idle', mode: 'chat', ...more });

const writes = (outcome: WriteOutcome) => {
  const sent: [string, object][] = [];
  return { sent, write: async (path: string, body: object) => (sent.push([path, body]), outcome) };
};

let ids = 0;
let time = 0;
const ports = { newId: () => `id-${++ids}`, now: () => time };
const press = (write: Write, command: '/compact' | '/clear', session = 'claude-one') => sendSlash(write, 'live', session, command, ports);

describe('the context meter', () => {
  test('counts tokens as on the web', () => {
    expect([950, 24_000, 199_600, 1_000_000, 1_250_000].map(fmtTok)).toEqual(['950', '24k', '200k', '1M', '1.3M']);
  });

  test('knows the share of the window only when it knows the window', () => {
    expect(ctxPct({ used: 50_000, window: 200_000 })).toBe(25);
    expect(ctxPct({ used: 300_000, window: 200_000 })).toBe(100);
    expect(ctxPct({ used: 50_000 })).toBeNull();
    expect(ctxText({ used: 50_000, window: 200_000 })).toBe('50k of 200k · 25%');
    expect(ctxText({ used: 50_000, window: null })).toBe('50k');
  });

  test('warns from half full and turns red from four fifths', () => {
    expect([null, 49, 50, 79, 80].map(ctxLevel)).toEqual(['ok', 'ok', 'warn', 'warn', 'hot']);
  });

  test('marks where the chat compacts by itself', () => {
    expect(ctxMark({ used: 1, window: 200_000, compactAt: 167_000 })).toBe(84);
    expect(ctxMark({ used: 1, window: 200_000 })).toBeNull();
  });
});

describe('compact and clear', () => {
  test('are offered only for a chat that rests', () => {
    expect(canCompact(claude({}))).toBe(true);
    expect(canCompact(claude({ state: 'needs-you' }))).toBe(true);
    expect(canCompact(claude({ state: 'error', unseen: false }))).toBe(true);
    expect(canCompact(claude({ state: 'error', unseen: true }))).toBe(false);
    expect(canCompact(claude({ state: 'working' }))).toBe(false);
    expect(canCompact(claude({ mode: 'terminal' }))).toBe(false);
    expect(canCompact(undefined)).toBe(false);
  });

  test('send the command once for a double tap, and again after it is answered', async () => {
    const { sent, write } = writes({ kind: 'ok', reply: { ok: true } });
    const [first, second] = [press(write, '/compact'), press(write, '/compact')];
    expect(second).toBe(first);
    expect(await first).toEqual({ ok: true });
    await press(write, '/clear');
    await press(write, '/compact');
    expect(sent).toEqual(['/compact', '/clear', '/compact'].map(text => ['send', { session: 'claude-one', text, msgId: expect.any(String) }]));
    expect(new Set(sent.map(([, body]) => (body as { msgId: string }).msgId)).size).toBe(3);
  });

  test('report a failure or a timeout and never send again by themselves', async () => {
    for (const outcome of [{ kind: 'unconfirmed', error: 'Not confirmed' }, { kind: 'refused', error: 'not a chat session' }] as WriteOutcome[]) {
      const { sent, write } = writes(outcome);
      expect(await press(write, '/clear')).toMatchObject({ ok: false, error: (outcome as { error: string }).error });
      expect(sent).toHaveLength(1);
    }
  });

  test('are new again when the last press was never confirmed long ago', async () => {
    const { sent, write } = writes({ kind: 'unconfirmed', error: 'Not confirmed' });
    await press(write, '/clear', 'claude-late');
    time += 60_000;
    await press(write, '/clear', 'claude-late');
    time += 11 * 60_000;
    await press(write, '/clear', 'claude-late');
    const [first, soon, late] = sent.map(([, body]) => (body as { msgId: string }).msgId);
    expect(soon).toBe(first!);
    expect(late).not.toBe(first!);
  });

  test('go out under the same id until the server has answered', async () => {
    const outcomes = ['unconfirmed', 'unconfirmed', 'ok', 'unconfirmed', 'refused', 'ok'].map(kind => ({ kind, error: '', reply: { ok: true } }) as unknown as WriteOutcome);
    const sent: string[] = [];
    const write: Write = async (_, body) => (sent.push(body.msgId as string), outcomes.shift()!);
    await press(write, '/clear', 'claude-two');
    await sendSlash(write, 'offline', 'claude-two', '/clear', ports);
    for (let i = 0; i < 5; i++) await press(write, '/clear', 'claude-two');
    const [a, b, c, d, e, f] = sent;
    expect([b, c, e]).toEqual([a, a, d]);
    expect(new Set([a, d, f]).size).toBe(3);
  });

  test('keep an id of their own for each chat and command', async () => {
    const { sent, write } = writes({ kind: 'unconfirmed', error: '' });
    await press(write, '/clear', 'claude-three');
    await press(write, '/compact', 'claude-three');
    await press(write, '/clear', 'claude-four');
    expect(new Set(sent.map(([, body]) => (body as { msgId: string }).msgId)).size).toBe(3);
  });

  test('are off, with the reason, while Claude works or a message is on its way', () => {
    const off = (more: object, info = claude({})) => slashOff(info, { working: false, outbox: [], queued: [], ...more });
    const item = (state: string) => ({ outbox: [{ state }] });
    expect(off({})).toBeNull();
    expect(off(item('failed'))).toBeNull();
    expect(off({ working: true })).toBe('Wait until Claude is idle');
    expect(off({}, claude({ state: 'working' }))).toBe('Wait until Claude is idle');
    for (const more of [item('sending'), item('unconfirmed'), { queued: [{ id: 'j1' }] }]) expect(off(more)).toBe('Wait until your last message has gone out');
  });

  test('send nothing while the app is offline', async () => {
    const { sent, write } = writes({ kind: 'ok', reply: { ok: true } });
    expect((await sendSlash(write, 'offline', 'claude-one', '/compact', ports)).ok).toBe(false);
    expect(sent).toHaveLength(0);
  });
});
