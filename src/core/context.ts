import type { ClaudeInfo, Ctx, Link } from './contract';
import { menuWrite } from './newchat';
import type { Write, WriteResult } from './outbox';

export const NOT_IDLE = 'Wait until Claude is idle';

export const fmtTok = (n: number): string => (n >= 1e6 ? (Math.round(n / 1e5) / 10).toString().replace(/\.0$/, '') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n));

export const ctxPct = (ctx: Ctx): number | null => (ctx.window ? Math.min(100, Math.round((ctx.used / ctx.window) * 100)) : null);

export const ctxLevel = (pct: number | null): 'ok' | 'warn' | 'hot' => (pct !== null && pct >= 80 ? 'hot' : pct !== null && pct >= 50 ? 'warn' : 'ok');

export const ctxMark = (ctx: Ctx): number | null => (ctx.compactAt && ctx.window ? Math.min(100, Math.round((ctx.compactAt / ctx.window) * 100)) : null);

export const ctxText = (ctx: Ctx): string => {
  const pct = ctxPct(ctx);
  return pct === null ? fmtTok(ctx.used) : `${fmtTok(ctx.used)} of ${fmtTok(ctx.window!)} · ${pct}%`;
};

const restingState = (claude: ClaudeInfo): boolean => ['idle', 'needs-you'].includes(claude.state) || (claude.state === 'error' && claude.unseen === false);

export const canCompact = (claude: ClaudeInfo | null | undefined): boolean => !!claude && claude.mode === 'chat' && restingState(claude);

const sending = new Map<string, Promise<WriteResult>>();

export function sendSlash(write: Write, link: Link, session: string, command: '/compact' | '/clear'): Promise<WriteResult> {
  const key = `${session} ${command}`;
  const sent = sending.get(key);
  if (sent) return sent;
  const next = menuWrite(write, link, 'send', { session, text: command }).finally(() => sending.delete(key));
  sending.set(key, next);
  return next;
}
