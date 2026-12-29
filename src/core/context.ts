import type { ChatState, ClaudeInfo, Ctx, Link, Ports } from './contract';
import { menuWrite } from './newchat';
import type { Write, WriteResult } from './outbox';

const NOT_IDLE = 'Wait until Claude is idle';
const ON_THE_WAY = 'Wait until your last message has gone out';
const REPEAT_MS = 10 * 60_000;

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

export const slashOff = (claude: ClaudeInfo | null | undefined, { working, outbox, queued }: Pick<ChatState, 'working' | 'outbox' | 'queued'>): string | null => {
  if (working || !canCompact(claude)) return NOT_IDLE;
  return queued.length || outbox.some(({ state }) => state === 'sending' || state === 'unconfirmed') ? ON_THE_WAY : null;
};

const sending = new Map<string, Promise<WriteResult>>();
const unsure = new Map<string, { msgId: string; at: number }>();

export function sendSlash(write: Write, link: Link, session: string, command: '/compact' | '/clear', { newId, now }: Pick<Ports, 'newId' | 'now'>): Promise<WriteResult> {
  const key = `${session} ${command}`;
  const sent = sending.get(key);
  if (sent) return sent;
  const last = unsure.get(key);
  const msgId = last && now() - last.at < REPEAT_MS ? last.msgId : newId();
  const next = menuWrite(write, link, 'send', { session, text: command, msgId })
    .then(result => {
      if (result.ok || result.reason === 'refused') unsure.delete(key);
      else if (result.reason === 'unconfirmed') unsure.set(key, { msgId, at: now() });
      return result;
    })
    .finally(() => sending.delete(key));
  sending.set(key, next);
  return next;
}
