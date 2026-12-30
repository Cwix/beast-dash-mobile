import type { Block, Row, RowKind, Run } from './contract'
import { blocksOf, shownRuns } from './markdown'
import { toolLook } from './rows'

export const FIND_TURNS = 200
const NUDGE = 1e-6

export type Hit = { key: string; kind: RowKind; part: number; at: number }
export type Place = { key: string; type: RowKind; alignment: number; n: number }
export type Find = { query: string; tools: boolean; hits: Hit[]; index: number; place: Place | null }
export type Marked = Run & { mark?: 'hit' | 'on' }

export type Reaches = (link: string) => boolean

const everywhere: Reaches = () => true

const runsText = (runs: Run[]): string => runs.map(r => r.text).join('')

export function textsOf(b: Block, reaches = everywhere): string[] {
  const shown = (runs: Run[]) => runsText(shownRuns(runs, reaches))
  if (b.kind === 'para' || b.kind === 'heading') return [shown(b.runs)]
  if (b.kind === 'list') return b.items.map(i => shown(i.runs))
  if (b.kind === 'quote') return b.blocks.flatMap(inner => textsOf(inner, reaches))
  if (b.kind === 'code') return [b.text]
  if (b.kind === 'table') return [b.head, ...b.rows].flatMap(r => b.head.map((_, x) => shown(r[x] ?? [])))
  return []
}

function readParts(row: Row, tools: boolean, reaches: Reaches): string[] {
  if (row.kind === 'user') return blocksOf(row.data.text, false, new Set()).flatMap(b => textsOf(b, reaches))
  if (row.kind === 'outbox') return blocksOf(row.data.item.text, false, new Set()).flatMap(b => textsOf(b, reaches))
  if (row.kind === 'event') return tools ? [row.data.text, row.data.out] : []
  if (row.kind === 'tools') {
    if (!tools) return []
    const [first] = row.data.steps
    if (row.data.steps.length === 1 && first?.name === 'AskUserQuestion') return (first.qs ?? []).flatMap((q, i) => [q, first.answers?.[i] ?? ''])
    if (row.data.steps.length === 1 && first?.name === 'TodoWrite' && first.todos) return first.todos.map(t => t.c)
    return row.data.steps.map(t => toolLook(t).label)
  }
  if (row.kind === 'ask' || row.kind === 'end' || row.kind === 'fold') return []
  return textsOf(row.data, reaches)
}

type Parts = { reaches: Reaches; texts: string[] }

const parts = [new WeakMap<Row, Parts>(), new WeakMap<Row, Parts>()] as const

export function partsOf(row: Row, tools: boolean, reaches = everywhere): string[] {
  const cache = parts[tools ? 1 : 0]
  const known = cache.get(row)
  if (known?.reaches === reaches) return known.texts
  const texts = readParts(row, tools, reaches)
  cache.set(row, { reaches, texts })
  return texts
}

const patternOf = (query: string): RegExp => new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')

const scanned = new WeakMap<Row, { query: string; tools: boolean; reaches: Reaches; hits: Hit[] }>()

function hitsIn(row: Row, query: string, pattern: RegExp, tools: boolean, reaches: Reaches): Hit[] {
  const last = scanned.get(row)
  if (last && last.tools === tools && last.reaches === reaches && (last.query === query || (!last.hits.length && query.startsWith(last.query)))) return last.hits
  const hits = partsOf(row, tools, reaches).flatMap((text, part) => Array.from(text.matchAll(pattern), m => ({ key: row.key, kind: row.kind, part, at: m.index })))
  scanned.set(row, { query, tools, reaches, hits })
  return hits
}

export function hitsOf(rows: Row[], query: string, tools: boolean, reaches = everywhere): Hit[] {
  if (!query) return []
  const pattern = patternOf(query)
  const out: Hit[] = []
  for (const row of rows) for (const hit of hitsIn(row, query, pattern, tools, reaches)) out.push(hit)
  return out
}

const sameHit = (a: Hit, b: Hit): boolean => a.key === b.key && a.part === b.part && a.at === b.at

function placeOf(rows: Row[], hit: Hit, tools: boolean, last: Place | null, reaches: Reaches): Place {
  const texts = partsOf(rows.find(r => r.key === hit.key)!, tools, reaches)
  const lengths = texts.map(t => (hit.kind === 'tools' ? 1 : t.length))
  const before = lengths.slice(0, hit.part).reduce((n, l) => n + l, 0) + (hit.kind === 'tools' ? 0 : hit.at)
  const at = before / Math.max(1, lengths.reduce((n, l) => n + l, 0))
  const n = (last?.n ?? 0) + 1
  return { key: hit.key, type: hit.kind, alignment: n % 2 === 0 ? at : at > 0.5 ? at - NUDGE : at + NUDGE, n }
}

export function search(last: Find | null, rows: Row[], query: string, tools: boolean, reaches = everywhere): Find {
  const hits = hitsOf(rows, query, tools, reaches)
  const kept = last?.hits[last.index]
  const same = kept ? hits.findIndex(h => sameHit(h, kept)) : -1
  const asked = !last || last.query !== query || last.tools !== tools || last.index < 0
  const index = same >= 0 ? same : asked ? hits.length - 1 : Math.min(last.index, hits.length - 1)
  const hit = hits[index]
  const place = !hit ? null : same >= 0 ? last!.place : placeOf(rows, hit, tools, last?.place ?? null, reaches)
  return { query, tools, hits, index, place }
}

export function stepFind(find: Find, rows: Row[], by: 1 | -1, reaches = everywhere): Find {
  if (!find.hits.length) return find
  const index = (find.index + by + find.hits.length) % find.hits.length
  return { ...find, index, place: placeOf(rows, find.hits[index]!, find.tools, find.place, reaches) }
}

export const counterOf = (find: Find): string => (!find.query ? '' : find.hits.length ? `${find.index + 1}/${find.hits.length}` : 'No matches')

export function markRuns(runs: Run[], query: string, on: number | null): Marked[] {
  const text = runsText(runs)
  const found = query ? Array.from(text.matchAll(patternOf(query)), m => ({ from: m.index, to: m.index + m[0].length })) : []
  if (!found.length) return runs
  const out: Marked[] = []
  let start = 0
  for (const run of runs) {
    const end = start + run.text.length
    let at = start
    const cut = (to: number, mark?: Marked['mark']) => {
      if (to <= at) return
      const { icon, host, ...rest } = run
      out.push({ ...(at === start ? run : rest), text: text.slice(at, to), ...(mark ? { mark } : {}) })
      at = to
    }
    for (const { from, to } of found) {
      if (to <= start || from >= end) continue
      cut(from)
      cut(Math.min(to, end), from === on ? 'on' : 'hit')
    }
    cut(end)
    start = end
  }
  return out
}

export function createFinds() {
  let open: string | null = null
  const listeners = new Set<() => void>()
  const set = (name: string | null) => {
    if (open === name) return
    open = name
    for (const listener of [...listeners]) listener()
  }
  return {
    of: (): string | null => open,
    subscribe(fn: () => void): () => void {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    open: (name: string) => set(name),
    close: () => set(null),
  }
}

export type Finds = ReturnType<typeof createFinds>
