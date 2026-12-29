import { describe, expect, test } from 'bun:test';
import { canCompact, ctxLevel, ctxMark, ctxPct, ctxText, fmtTok, sendSlash } from '../src/core/context';
import type { ClaudeInfo } from '../src/core/contract';
import type { WriteOutcome } from '../src/core/outbox';

const claude = (more: Partial<ClaudeInfo>): ClaudeInfo => ({ state: 'idle', mode: 'chat', ...more });

const writes = (outcome: WriteOutcome) => {
  const sent: [string, object][] = [];
  return { sent, write: async (path: string, body: object) => (sent.push([path, body]), outcome) };
};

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
    const [first, second] = [sendSlash(write, 'live', 'claude-one', '/compact'), sendSlash(write, 'live', 'claude-one', '/compact')];
    expect(second).toBe(first);
    expect(await first).toEqual({ ok: true });
    await sendSlash(write, 'live', 'claude-one', '/clear');
    await sendSlash(write, 'live', 'claude-one', '/compact');
    expect(sent).toEqual(['/compact', '/clear', '/compact'].map(text => ['send', { session: 'claude-one', text }]));
  });

  test('report a failure or a timeout and never send again by themselves', async () => {
    for (const outcome of [{ kind: 'refused', error: 'not a chat session' }, { kind: 'unconfirmed', error: 'Not confirmed' }] as WriteOutcome[]) {
      const { sent, write } = writes(outcome);
      expect(await sendSlash(write, 'live', 'claude-one', '/clear')).toMatchObject({ ok: false, error: (outcome as { error: string }).error });
      expect(sent).toHaveLength(1);
    }
  });

  test('send nothing while the app is offline', async () => {
    const { sent, write } = writes({ kind: 'ok', reply: { ok: true } });
    expect((await sendSlash(write, 'offline', 'claude-one', '/compact')).ok).toBe(false);
    expect(sent).toHaveLength(0);
  });
});
