import { getDefaults, Lexer, Tokenizer, type Token, type Tokens } from 'marked'
import type { Block, ImageBlock, Run } from './contract'
import { isPicture, isVideo } from './pictures'
import { pullKey } from './pulls'
import SHARED_CHAT from './shared-chat.cjs'

const LIST_DEPTH = 8
const PARA_CHARS = 4000
const LEX_CHARS = 2000
const CACHE_CHARS = 2_000_000
const TOO_DEEP = /^[ \t]*(?:(?:>|[-+*]|\d{1,9}[.)])[ \t]*){32}|^[ \t]{64,}(?:[-+*]|\d{1,9}[.)])[ \t]|[*_~]{64}/m
const FENCED = /^ {0,3}(`{3,}|~{3,})[^`\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|$(?![\s\S]))/gm

const MEDIA_PATH = /(?<![\w/.~:#-])~?\/[^\s<>`|*,"'()[\]]+\.(?:png|jpe?g|gif|webp|mp4|mov|m4v|webm|mkv)(?![\w/])/gi
const FILE = /[^/]\.[A-Za-z0-9]{1,8}(?::\d+){0,2}$/
const BARE_PATH = /(?<![\w/.~:#-])~?\/[^\s<>`|*,"]+/g
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' }

const decode = (s: string): string => s.replace(/&(?:amp|lt|gt|quot|nbsp|#39);/g, m => ENTITIES[m]!)

export const isWebLink = (url: string): boolean => /^https?:\/\/\S+$/i.test(url)

const isPath = (p: string): boolean => p.startsWith('/') || p.startsWith('~/')

const isMediaPath = (p: string): boolean => isPath(p) && (isPicture(p) || isVideo(p))

const isFilePath = (p: string): boolean => isPath(p) && FILE.test(p)

const linkable = (href: string): boolean => isWebLink(href) || isFilePath(href)

function linked(run: Run): Run[] {
  if (run.link) return [run]
  if (run.code) return isFilePath(run.text) && !/\s(?:~?\/|--)/.test(run.text) ? [{ ...run, link: run.text }] : [run]
  const out: Run[] = []
  let from = 0
  for (const match of run.text.matchAll(BARE_PATH)) {
    const path = SHARED_CHAT.trimLink(match[0])
    if (!FILE.test(path)) continue
    if (match.index > from) out.push({ ...run, text: run.text.slice(from, match.index) })
    out.push({ ...run, text: path, link: path })
    from = match.index + path.length
  }
  if (from < run.text.length) out.push(from ? { ...run, text: run.text.slice(from) } : run)
  return out
}

type Style = Omit<Run, 'text'>
type Piece = Run | { image: { src: string; alt: string; link?: string } } | { show: { id: string; heights: number[]; title: string } }

function inline(tokens: Token[], style: Style, out: Piece[]): void {
  const push = (text: string, extra: Style = style) => {
    if (!text) return
    const last = out[out.length - 1]
    if (last && 'text' in last && last.bold === extra.bold && last.italic === extra.italic && last.strike === extra.strike && last.code === extra.code && last.link === extra.link) last.text += text
    else out.push({ text, ...extra })
  }
  for (const t of tokens) {
    if (t.type === 'strong') inline(t.tokens ?? [], { ...style, bold: true }, out)
    else if (t.type === 'em') inline(t.tokens ?? [], { ...style, italic: true }, out)
    else if (t.type === 'del') inline(t.tokens ?? [], { ...style, strike: true }, out)
    else if (t.type === 'codespan') push((t as Tokens.Codespan).text, { ...style, code: true })
    else if (t.type === 'br') push('\n')
    else if (t.type === 'link') {
      const { href } = t as Tokens.Link
      inline(t.tokens ?? [], linkable(href) ? { ...style, link: href } : style, out)
    } else if (t.type === 'image') {
      const { href, text } = t as Tokens.Image
      const show = SHARED_CHAT.showOf(href)
      if (show) out.push({ show: { ...show, title: decode(text) } })
      else if (isMediaPath(href)) out.push({ image: { src: href, alt: text, ...(style.link ? { link: style.link } : {}) } })
      else push(text || href, linkable(href) ? { ...style, link: href } : style)
    } else if (t.type === 'html') push((t as Tokens.HTML).raw)
    else if (t.type === 'escape') push(decode((t as Tokens.Escape).text))
    else if (t.type === 'text') {
      const text = t as Tokens.Text
      if (text.tokens) inline(text.tokens, style, out)
      else push(decode(text.text))
    } else if (t.type !== 'checkbox') push(t.raw)
  }
}

function splitRuns(runs: Run[], max: number): Run[][] {
  const out: Run[][] = []
  let cur: Run[] = []
  let size = 0
  const close = () => {
    out.push(cur)
    cur = []
    size = 0
  }
  for (const run of runs) {
    let text = run.text
    while (size + text.length > max) {
      const room = max - size
      const at = Math.max(text.lastIndexOf('\n', room), text.lastIndexOf(' ', room))
      if (at <= 0 && cur.length) {
        close()
        continue
      }
      const cut = at > 0 ? at : room
      cur.push({ ...run, text: text.slice(0, cut) })
      close()
      text = text.slice(at > 0 ? cut + 1 : cut)
    }
    if (text) {
      cur.push({ ...run, text })
      size += text.length
    }
  }
  if (cur.length) close()
  return out
}

function flow(tokens: Token[], make: (runs: Run[]) => Block, out: Block[]): void {
  const pieces: Piece[] = []
  inline(tokens, {}, pieces)
  let runs: Run[] = []
  const flush = () => {
    if (runs.some(r => r.text.trim())) for (const chunk of splitRuns(runs, PARA_CHARS)) out.push(make(chunk))
    runs = []
  }
  for (const piece of pieces) {
    if ('image' in piece) {
      flush()
      out.push({ kind: 'image', ...piece.image })
    } else if ('show' in piece) {
      flush()
      out.push({ kind: 'show', ...piece.show })
    } else for (const run of linked(piece)) runs.push(run)
  }
  flush()
}

const cell = (tokens: Token[]): Run[] => {
  const pieces: Piece[] = []
  inline(tokens, {}, pieces)
  return pieces.flatMap(p => ('image' in p ? [{ text: p.image.alt || p.image.src, link: p.image.src }] : 'show' in p ? [{ text: p.show.title }] : linked(p)))
}

const nested = (depth: number): { depth?: number } => (depth ? { depth } : {})

function list(t: Tokens.List, depth: number, out: Block[]): void {
  const level = Math.min(depth, LIST_DEPTH)
  t.items.forEach((item, i) => {
    const marker = t.ordered ? `${Number(t.start || 1) + i}.` : '•'
    const checked = item.task ? !!item.checked : null
    let marked = false
    const row = (runs: Run[]): Block => ({ kind: 'list', items: [{ depth: level, marker, checked, runs }] })
    for (const child of item.tokens) {
      if (child.type === 'space' || child.type === 'checkbox') continue
      if (child.type === 'text' || child.type === 'paragraph') {
        flow((child as Tokens.Text).tokens ?? [child], runs => {
          if (marked) return { kind: 'para', runs, depth: level + 1 }
          marked = true
          return row(runs)
        }, out)
        continue
      }
      if (!marked) out.push(row([]))
      marked = true
      if (child.type === 'list') list(child as Tokens.List, level + 1, out)
      else block(child, level + 1, out)
    }
    if (!marked) out.push(row([]))
  })
}

function quote(tokens: Token[], depth: number, out: Block[]): void {
  for (const t of tokens) {
    if (t.type === 'blockquote') quote(t.tokens ?? [], depth + 1, out)
    else {
      const inner: Block[] = []
      block(t, 0, inner)
      for (const b of inner) out.push({ kind: 'quote', blocks: [b], ...nested(Math.min(depth, LIST_DEPTH)) })
    }
  }
}

function block(t: Token, depth: number, out: Block[]): void {
  if (t.type === 'space' || t.type === 'def') return
  if (t.type === 'code') {
    const { text, lang } = t as Tokens.Code
    out.push({ kind: 'code', lang: lang?.trim().split(/\s+/)[0] || null, text, ...nested(depth) })
  } else if (t.type === 'table') {
    const { align, header, rows } = t as Tokens.Table
    out.push({ kind: 'table', align, head: header.map(c => cell(c.tokens)), rows: rows.map(r => r.map(c => cell(c.tokens))) })
  } else if (t.type === 'list') list(t as Tokens.List, depth, out)
  else if (t.type === 'blockquote') quote(t.tokens ?? [], 0, out)
  else if (t.type === 'hr') out.push({ kind: 'divider' })
  else if (t.type === 'heading') flow(t.tokens ?? [], runs => ({ kind: 'heading', level: (t as Tokens.Heading).depth, runs }), out)
  else if (t.type === 'html') {
    const text = t.raw.replace(/\n+$/, '')
    if (text) for (const runs of splitRuns([{ text }], PARA_CHARS)) out.push({ kind: 'para', runs, ...nested(depth) })
  } else flow((t as Tokens.Paragraph).tokens ?? [{ type: 'text', raw: t.raw, text: t.raw } as Tokens.Text], runs => ({ kind: 'para', runs, ...nested(depth) }), out)
}

function sections(text: string): string[] {
  const out: string[] = []
  let from = 0
  let at = 0
  let fence = ''
  let blank = false
  for (const line of text.split('\n')) {
    if (!fence && blank && /^[^\s\-*+>|\d<[]/.test(line)) {
      out.push(text.slice(from, at))
      from = at
    }
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && !fence) fence = mark
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = ''
    blank = !fence && !line.trim()
    at += line.length + 1
  }
  out.push(text.slice(from))
  return out
}

const cache = new Map<string, Block[]>()
let cached = 0

const plain = (text: string): Block[] => splitRuns([{ text }], PARA_CHARS).map(runs => ({ kind: 'para', runs }))

function pieces(src: string): string[] {
  if (src.length <= LEX_CHARS) return [src]
  const out: string[] = []
  let from = 0
  let safe = 0
  let code = ''
  let bold = false
  let brackets = 0
  for (const { 0: mark, index } of src.matchAll(/`+|\*\*|[[\]]|\s+/g)) {
    if (mark[0] === '`') code = code ? (code === mark ? '' : code) : mark
    else if (mark.trim()) {
      if (code) continue
      if (mark === '**') bold = !bold
      else brackets = Math.max(0, brackets + (mark === '[' ? 1 : -1))
    } else {
      const stuck = index - from > LEX_CHARS * 2
      if (stuck || (!code && !bold && !brackets)) safe = index + mark.length
      if (index - from < LEX_CHARS || safe === from) continue
      out.push(src.slice(from, safe))
      from = safe
      if (!stuck) continue
      code = ''
      bold = false
      brackets = 0
    }
  }
  if (from < src.length) out.push(src.slice(from))
  return out.flatMap(piece => (piece.length > LEX_CHARS * 4 ? piece.match(/[\s\S]{1,2000}/g)! : [piece]))
}

class PieceLexer extends Lexer {
  override inlineTokens(src: string, tokens: Token[] = []): Token[] {
    for (const piece of pieces(src)) super.inlineTokens(piece, tokens)
    return tokens
  }
}

const visible = (text: string): string => text.replace(/[\s|\\:-]/g, '')

class WholeTokenizer extends Tokenizer {
  override def(): undefined {}

  override fences(src: string): Tokens.Code | undefined {
    const token = super.fences(src)
    return token?.lang && /\s/.test(token.lang.trim()) ? { ...token, lang: '', text: token.raw.trimEnd() } : token
  }

  override table(src: string): Tokens.Table | undefined {
    const token = super.table(src)
    if (!token) return
    const cells = [token.header, ...token.rows].flat().map(c => c.text)
    return visible(cells.join('')) === visible(token.raw) ? token : undefined
  }

  override link(src: string): Tokens.Link | Tokens.Image | undefined {
    const token = super.link(src)
    if (token?.type === 'image') return { ...token, href: '', text: token.raw } as Tokens.Image
    if (!token || (linkable(token.href) && !token.title && !SHARED_CHAT.misnamed(token.href, token.text))) return token
    return { ...token, tokens: [{ type: 'html', raw: token.raw, text: token.raw }] } as Tokens.Link
  }
}

function rich(section: string, whole = false): Block[] {
  if (TOO_DEEP.test(section.replace(FENCED, ''))) return plain(section)
  try {
    const out: Block[] = []
    for (const t of new PieceLexer(whole ? { ...getDefaults(), tokenizer: new WholeTokenizer() } : undefined).lex(section)) block(t, 0, out)
    return out
  } catch {
    return plain(section)
  }
}

function mapRuns(b: Block, change: (runs: Run[]) => Run[]): Block {
  if (b.kind === 'para' || b.kind === 'heading') return { ...b, runs: change(b.runs) }
  if (b.kind === 'list') return { ...b, items: b.items.map(i => ({ ...i, runs: change(i.runs) })) }
  if (b.kind === 'quote') return { ...b, blocks: b.blocks.map(inner => mapRuns(inner, change)) }
  if (b.kind === 'table') return { ...b, head: b.head.map(change), rows: b.rows.map(r => r.map(change)) }
  return b
}

function lookOf(link: string, text: string): Pick<Run, 'text' | 'icon' | 'host' | 'pull'> | null {
  if (isPath(link)) {
    const { path, label } = SHARED_CHAT.fileOf(link, text)
    return { text: label, icon: isPicture(path) ? 'photo' : isVideo(path) ? 'play' : 'file' }
  }
  const web = SHARED_CHAT.linkOf(link, text)
  return web && { text: web.label, icon: web.icon, ...(web.icon === 'site' ? { host: SHARED_CHAT.iconHost(web.host)! } : {}), ...(web.kind === 'pull' ? { pull: pullKey(web) } : {}) }
}

function labelled(runs: Run[]): Run[] {
  const out: Run[] = []
  for (let i = 0; i < runs.length; ) {
    const { link } = runs[i]!
    let end = i + 1
    while (link && runs[end]?.link === link) end++
    const same = runs.slice(i, end)
    i = end
    if (!link) {
      out.push(...same)
      continue
    }
    const text = same.map(r => r.text).join('')
    const look = lookOf(link, text)
    if (!look) out.push(...same.map(({ link, ...run }) => run))
    else if (look.text === text) out.push({ ...same[0]!, ...look, text: same[0]!.text }, ...same.slice(1))
    else out.push({ ...same[0]!, ...look, raw: text })
  }
  return out
}

export const shownRuns = (runs: Run[], reaches: (link: string) => boolean): Run[] =>
  runs.map(run => {
    if (!run.link) return run
    if (isWebLink(run.link) || reaches(run.link)) {
      if (run.raw === undefined || !run.code) return run
      const { code, ...plainer } = run
      return plainer
    }
    const { link, icon, host, raw = run.text, ...rest } = run
    return { ...rest, text: raw }
  })

export function stillTyped(b: Block): Block {
  const last = written(b).at(-1)
  return last?.link ? mapRuns(b, runs => runs.map(r => (r.link === last.link ? { ...r, typing: true } : r))) : b
}

function parse(section: string): Block[] {
  const hit = cache.get(section)
  if (hit) return hit
  const out = rich(section).map(b => mapRuns(b, labelled))
  cache.set(section, out)
  cached += section.length
  for (const key of cache.keys()) {
    if (cached <= CACHE_CHARS) break
    cache.delete(key)
    cached -= key.length
  }
  return out
}

function written(b: Block): Run[] {
  if (b.kind === 'para' || b.kind === 'heading') return b.runs
  if (b.kind === 'list') return b.items.flatMap(i => i.runs)
  if (b.kind === 'quote') return b.blocks.flatMap(written)
  if (b.kind === 'table') return [...b.head, ...b.rows.flat()].flat()
  return []
}

export const tilesIn = (b: Block): ImageBlock[] => {
  if (b.kind === 'quote') return b.blocks.flatMap(tilesIn)
  return b.kind === 'image' ? [b, ...(b.rest ?? [])] : []
}

const joined = (first: ImageBlock, next: ImageBlock): ImageBlock => ({ ...first, rest: [...(first.rest ?? []), next] })

function grouped(blocks: Block[]): Block[] {
  const out: Block[] = []
  for (const b of blocks) {
    const last = out.at(-1)
    if (b.kind === 'image' && last?.kind === 'image') out[out.length - 1] = joined(last, b)
    else if (b.kind === 'quote' && last?.kind === 'quote' && b.depth === last.depth && b.blocks[0]!.kind === 'image' && last.blocks[0]!.kind === 'image') out[out.length - 1] = { ...last, blocks: [joined(last.blocks[0]!, b.blocks[0]!)] }
    else out.push(b)
  }
  return out
}

const fromHome = (path: string): string => path.replace(/^\/(?:home|Users)\/[^/]+\//, '~/')

export function blocksOf(text: string, whole = false, shown?: Set<string>): Block[] {
  const clean = text.replace(/\r\n?/g, '\n').replace(/\0/g, '')
  const tiled = new Set(shown)
  const source = shown && !whole ? SHARED_CHAT.pictureText(clean, fromHome, shown).text : clean
  const blocks = sections(source).flatMap(section => (whole ? rich(section, true) : parse(section)))
  for (const { src } of blocks.flatMap(tilesIn)) {
    tiled.add(fromHome(src))
    shown?.add(fromHome(src))
  }
  return grouped(blocks.flatMap(b => {
    const named = written(b)
      .flatMap(r => (r.link && isWebLink(r.link) ? [] : r.link && isMediaPath(r.link) ? [r.link] : r.text.match(MEDIA_PATH) ?? []))
      .filter(path => !tiled.has(fromHome(path)) && tiled.add(fromHome(path)))
    for (const path of named) shown?.add(fromHome(path))
    return [b, ...named.map((src): Block => ({ kind: 'image', src, alt: src.split('/').pop()! }))]
  }))
}
