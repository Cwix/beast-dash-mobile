import type { BackgroundWork, Block, ChatState, Row, RowData, RowKind, RowOf, Step, ToolStep, Turn } from './contract'
import { blocksOf } from './markdown'
import { isVideo } from './pictures'

const LIVE_SLACK = 3000

export type ToolCat = 'cmd' | 'read' | 'edit' | 'search' | 'agent' | 'web' | 'other'
export type ToolLook = { label: string; sub: string; meta: string; cat: ToolCat; tag: string | null }

const fileBase = (p: string | null | undefined): string => String(p || '').split('/').pop()!

export const durationText = (ms: number): string => {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

export function backgroundText({ agents, commands }: BackgroundWork): string {
  const running = commands > 1 ? `${commands} commands running` : commands ? 'Command running' : ''
  if (agents) return [`${agents} agent${agents === 1 ? '' : 's'} working`, running].filter(Boolean).join(' · ')
  return running || 'Waiting'
}

export function toolLook(t: ToolStep): ToolLook {
  const n = t.name || ''
  const look = (label: string, cat: ToolCat, more: Partial<ToolLook> = {}): ToolLook => ({ label, cat, sub: '', meta: '', tag: null, ...more })
  const known = (detail: string | null | undefined, label: string) => (detail ? label : t.what || n)
  if (n === 'Bash' || n === 'PowerShell') return look(t.desc || t.cmd || t.what || 'command', 'cmd', { sub: t.desc ? t.cmd ?? '' : '', meta: t.bg ? 'background' : '' })
  if (n === 'Read') return look(known(t.file, `Read ${fileBase(t.file)}`), 'read', { meta: t.image ? 'image' : t.lines ? `${t.lines} lines` : '' })
  if (n === 'Edit' || n === 'MultiEdit') return look(known(t.file, `file edited: ${fileBase(t.file)}`), 'edit')
  if (n === 'Write') return look(known(t.file, `${t.created ? 'file created: ' : 'file written: '}${fileBase(t.file)}`), 'edit')
  if (n === 'NotebookEdit') return look(known(t.file, `file edited: ${fileBase(t.file)}`), 'edit')
  if (n === 'Grep' || n === 'Glob') return look(known(t.pattern, `${n === 'Grep' ? 'Search ' : 'Find '}${t.pattern}`), 'search', { meta: t.count != null ? `${t.count}${n === 'Glob' ? ' files' : ' hits'}` : '' })
  if (n === 'Agent' || n === 'Task') return look(known(t.desc, `Agent · ${t.desc}`), 'agent', { meta: [t.sub, t.bg ? 'background' : ''].filter(Boolean).join(' · ') })
  if (n === 'WebSearch') return look(known(t.query, `Web search · ${t.query}`), 'web')
  if (n === 'WebFetch') return look(known(t.url, `Fetch ${/^[a-z]+:\/\/([^/?#]+)/i.exec(t.url ?? '')?.[1] ?? t.url}`), 'web')
  if (n === 'TodoWrite') return look('Updated the to-do list', 'other', { tag: 'to-do list' })
  if (n === 'Skill') return look(t.what || 'Skill', 'other', { tag: 'a skill' })
  const mcp = /^mcp__(.+?)__(.+)$/.exec(n)
  if (mcp) {
    const server = mcp[1]!.replace(/^claude[-_]in[-_]/, '').replace(/^claude_ai_/, '').replace(/_/g, ' ')
    return look(`${server} · ${mcp[2]!.replace(/_/g, ' ')}`, 'other', { tag: server })
  }
  return look(t.what || n, 'other', { tag: n })
}

export function groupSummary(tools: ToolStep[]): string {
  const count: Partial<Record<ToolCat, number>> = {}
  const tags: string[] = []
  for (const t of tools) {
    const { cat, tag } = toolLook(t)
    count[cat] = (count[cat] ?? 0) + 1
    if (tag && !tags.includes(tag)) tags.push(tag)
  }
  const part = (cat: ToolCat, one: string, many: string) => (count[cat] ? (count[cat] === 1 ? one : many.replace('#', String(count[cat]))) : null)
  return [
    part('cmd', 'ran a command', 'ran # commands'),
    part('edit', 'edited a file', 'edited # files'),
    part('read', 'read a file', 'read # files'),
    part('search', 'searched', '# searches'),
    part('agent', 'started an agent', 'started # agents'),
    part('web', 'looked something up', '# web lookups'),
    count.other ? `used ${tags.slice(0, 2).join(', ')}${tags.length > 2 ? ` +${tags.length - 2}` : ''}` : null,
  ].filter(Boolean).join(' · ')
}

const isInline = (t: ToolStep): boolean => t.name === 'AskUserQuestion' || (t.name === 'TodoWrite' && !!t.todos)

function hashOf(data: object): string {
  const s = JSON.stringify(data, (k, v) => (k === 'turnId' ? undefined : v))
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return `${(h >>> 0).toString(36)}.${s.length.toString(36)}`
}

const row = <K extends RowKind>(key: string, kind: K, data: RowData[K]): Row => ({ key, kind, hash: hashOf(data), data }) as RowOf<K> as Row

const blockHashes = new WeakMap<Block, string>()

function blockRow(key: string, data: Block): Row {
  const hash = blockHashes.get(data) ?? hashOf(data)
  blockHashes.set(data, hash)
  return { key, kind: data.kind, hash, data } as Row
}

function stepRows(prefix: string, turnId: string, steps: Step[]): Row[] {
  const out: Row[] = []
  let text = ''
  let segment = 0
  let other = 0
  let run: ToolStep[] = []
  const failed = steps.some(s => s.k === 'text' && s.failed)
  const tools = (list: ToolStep[]) => out.push(row(`${prefix}:g:${list[0]!.id}`, 'tools', { turnId, steps: list, live: list.some(t => !t.done && !t.stale) }))
  const flushTools = () => {
    if (failed && run.length === 1) out.push(row(`${prefix}:g:${run[0]!.id}`, 'tools', { turnId, steps: run, live: !run[0]!.done && !run[0]!.stale }))
    else if (run.length) tools(run)
    run = []
  }
  const flushText = () => {
    if (!text.trim()) return
    let at = 0
    const pictures = new Map<string, number>()
    for (const b of blocksOf(text)) {
      if (b.kind !== 'image') {
        out.push(blockRow(`${prefix}:t${segment}:${at++}`, b))
        continue
      }
      const before = pictures.get(b.src) ?? 0
      pictures.set(b.src, before + 1)
      out.push(blockRow(`${prefix}:t${segment}:img:${b.src}${before ? `:${before}` : ''}`, b))
    }
    text = ''
    segment++
  }
  for (const step of steps) {
    if (step.k === 'tool') {
      if (step.name === 'AskUserQuestion' && !step.qs?.length) continue
      flushText()
      if (isInline(step)) {
        flushTools()
        tools([step])
      } else run.push(step)
    } else if (step.k === 'text' && !step.failed) {
      if (!step.text.trim()) continue
      flushTools()
      text = text ? `${text}\n\n${step.text}` : step.text
    } else {
      flushTools()
      flushText()
      const odd = step as { k: string; text?: string; what?: string }
      if (odd.k === 'text') out.push(row(`${prefix}:fail:${other++}`, 'event', { turnId, text: odd.text ?? '', out: '', ts: null, tone: 'error' }))
      else out.push(row(`${prefix}:other:${other++}`, 'para', { kind: 'para', runs: [{ text: odd.text || odd.what || odd.k }] }))
    }
  }
  flushTools()
  flushText()
  return out
}

function turnRows(turn: Turn, prefix: string): Row[] {
  const ts = turn.ts ?? null
  const text = turn.text ?? ''
  if (turn.role === 'user') return [row(turn.id, 'user', { turnId: turn.id, text, ts, queued: !!turn.queued })]
  if (turn.role === 'shell') return [row(turn.id, 'event', { turnId: turn.id, text: `! ${text}`, out: turn.out ?? '', ts, tone: 'shell' })]
  if (turn.role === 'event') {
    const tone = turn.status === 'failed' || turn.status === 'killed' ? 'error' : 'plain'
    return [row(turn.id, 'event', { turnId: turn.id, text: turn.status === 'interrupted' ? 'interrupted' : text, out: '', ts, tone })]
  }
  if (turn.role !== 'assistant') return text ? [row(turn.id, 'para', { kind: 'para', runs: [{ text }] })] : []
  const rows = stepRows(prefix, turn.id, turn.steps ?? [])
  const took = turn.dur ? `worked ${durationText(turn.dur)}` : turn.stopped != null ? `you stopped it after ${durationText(turn.stopped)}` : null
  if (took) rows.push(row(`${prefix}:end`, 'event', { turnId: turn.id, text: took, out: '', ts, tone: 'plain' }))
  return rows
}

type Answering = { prefix: string; startedAt: number; turnId: string | null }

const answering = new Map<string, Answering>()
const prefixes = new Map<string, string>()
const finished = new WeakMap<Turn, { prefix: string; rows: Row[] }>()

function prefixOf(name: string, turn: Turn): string {
  const live = answering.get(name)
  if (turn.role === 'assistant' && live && !live.turnId && (turn.ts ?? 0) >= live.startedAt - LIVE_SLACK) {
    live.turnId = turn.id
    prefixes.set(turn.id, live.prefix)
  }
  return prefixes.get(turn.id) ?? turn.id
}

export function rowsOf(state: ChatState): Row[] {
  const { live } = state
  if (live) {
    const prefix = `l:${live.id}:${live.startedAt}`
    if (answering.get(state.name)?.prefix !== prefix) answering.set(state.name, { prefix, startedAt: live.startedAt, turnId: null })
  }
  const out: Row[] = []
  for (const turn of state.turns) {
    if (live && turn.role === 'assistant' && (turn.ts ?? 0) >= live.startedAt - LIVE_SLACK) continue
    const prefix = live ? prefixes.get(turn.id) ?? turn.id : prefixOf(state.name, turn)
    let cached = finished.get(turn)
    if (cached?.prefix !== prefix) {
      cached = { prefix, rows: turnRows(turn, prefix) }
      finished.set(turn, cached)
    }
    for (const r of cached.rows) out.push(r)
  }
  for (const item of state.outbox) if (item.mode === 'now') out.push(row(`o:${item.id}`, 'outbox', { from: 'outbox', item }))
  if (live) out.push(...stepRows(answering.get(state.name)!.prefix, live.id, live.steps))
  for (const ask of state.asks) out.push(row(`ask:${ask.rid}`, 'ask', { ask, enabled: state.link === 'live' }))
  for (const item of state.outbox) if (item.mode === 'queue') out.push(row(`o:${item.id}`, 'outbox', { from: 'outbox', item }))
  for (const item of state.queued) out.push(row(`q:${item.id}`, 'outbox', { from: 'queued', item }))
  out.push(row('end', 'end', { working: state.working, since: state.since, background: state.background }))
  return out
}

const picturesIn = (b: Block): string[] => {
  if (b.kind === 'quote') return b.blocks.flatMap(picturesIn)
  return b.kind === 'image' && !isVideo(b.src) ? [b.src] : []
}

export const picturesOf = (state: ChatState): string[] => [
  ...new Set(rowsOf(state).flatMap(r => (r.kind === 'image' || r.kind === 'quote' ? picturesIn(r.data) : []))),
]

const halted =(steps: Step[]): Step[] => steps.map(step => (step.k === 'tool' && !step.done ? { ...step, stale: true } : step))

export const removedRowsOf = (state: ChatState): Row[] =>
  rowsOf({
    ...state,
    turns: state.turns.map(turn => (turn.steps ? { ...turn, steps: halted(turn.steps) } : turn)),
    live: state.live && { ...state.live, steps: halted(state.live.steps) },
    asks: [],
    working: false,
    background: null,
  })

const runsText = (runs: { text: string }[]): string => runs.map(r => r.text).join('')

function blockText(b: Block): string {
  if (b.kind === 'para' || b.kind === 'heading') return runsText(b.runs)
  if (b.kind === 'list') return b.items.map(i => `${'  '.repeat(i.depth)}${i.marker} ${runsText(i.runs)}`).join('\n')
  if (b.kind === 'quote') return b.blocks.map(blockText).join('\n')
  if (b.kind === 'code') return b.text
  if (b.kind === 'table') return [b.head, ...b.rows].map(r => r.map(runsText).join('\t')).join('\n')
  if (b.kind === 'image') return b.src
  return ''
}

export function copyTextOf(r: Row): string {
  if (r.kind === 'user') return r.data.text
  if (r.kind === 'event') return [r.data.text, r.data.out].filter(Boolean).join('\n')
  if (r.kind === 'tools') return r.data.steps.map(t => t.cmd || toolLook(t).label).join('\n')
  if (r.kind === 'outbox') return r.data.item.text
  if (r.kind === 'ask') return r.data.ask.what
  if (r.kind === 'end') return ''
  return blockText(r.data)
}
