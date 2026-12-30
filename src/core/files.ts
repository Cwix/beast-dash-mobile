import type { Api } from './api'
import type { DashState, Server, TreeEntry } from './contract'
import { isPicture, isVideo } from './pictures'
import SHARED_CHAT from './shared-chat.cjs'

export type FileTarget = { path: string; line?: number }

export type FileView =
  | { state: 'text'; name: string; size: number; text: string; truncated: boolean; markdown: boolean }
  | { state: 'media'; name: string; size: number }
  | { state: 'unsupported'; name: string; size: number }
  | { state: 'refused' | 'lost'; message: string }

export type Line = { number: number | null; text: string; hit: boolean }

type Roots = Pick<DashState, 'host' | 'projects'> | null

const PDF = /\.pdf$/i
const MARKDOWN = /\.(md|markdown)$/i
const SEGMENT = /.{1,1000}/gsu
const CHUNK_LINES = 30
const CHUNK_CHARS = 4000
const LEAD_LINES = 3

const rootsOf = (state: Roots): string[] => {
  const home = state?.host?.home
  const dev = state?.host?.devRoot
  if (!home || !dev) return []
  return [`${home}/Downloads`, `${dev}/.pasted`, ...(state.projects ?? []).flatMap(p => [p.path, ...(p.worktreePaths ?? [])])]
}

export const rootsKey = (state: Roots): string => [state?.host?.home, ...rootsOf(state)].join('\n')

const isLoosePicture = (path: string, state: Roots): boolean => {
  const dev = state?.host?.devRoot
  return !!dev && path.startsWith(`${dev}/`) && !path.slice(dev.length).includes('/.') && (isPicture(path) || isVideo(path))
}

export function filePath(raw: string, state: Roots): FileTarget | null {
  const [, written, line] = /^([\s\S]*?)(?::(\d+)(?::\d+)?)?$/.exec(raw)!
  const path = written!.startsWith('~/') ? `${state?.host?.home}${written!.slice(1)}` : written!
  if (!/[^/]\.[A-Za-z0-9]{1,8}$/.test(path) || /(^|\/)\.\.(\/|$)|[\r\n\u2028\u2029]|\p{Surrogate}/u.test(path)) return null
  if (!rootsOf(state).some(root => path.startsWith(`${root}/`)) && !isLoosePicture(path, state)) return null
  return line ? { path, line: Number(line) } : { path }
}

export const fileLink = (server: Pick<Server, 'url'>, { path, line }: FileTarget): string =>
  server.url.replace(/\/+$/, '') + SHARED_CHAT.fileAddress(path, line)

export const newestFirst = (entries: TreeEntry[]): TreeEntry[] =>
  entries.toSorted((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name))

export async function loadFile(api: Pick<Api, 'locate' | 'read'>, path: string): Promise<FileView> {
  const found = await api.locate(path)
  if (!found.ok) return { state: found.failure === 'refused' ? 'refused' : 'lost', message: found.error }
  const { id, rel, name, size } = found.data
  if (isPicture(name) || isVideo(name)) return { state: 'media', name, size }
  if (PDF.test(name)) return { state: 'unsupported', name, size }
  const read = await api.read(id, rel)
  if (!read.ok) return { state: read.failure === 'refused' ? 'refused' : 'lost', message: read.error }
  const { text, truncated } = read.data
  if (read.data.binary || text === null) return { state: 'unsupported', name, size }
  return { state: 'text', name, size, text, truncated, markdown: MARKDOWN.test(name) }
}

export function chunksOf(text: string, line?: number): Line[][] {
  const lines = text.split(/\r\n?|\n/)
  if (lines.length > 1 && !lines[lines.length - 1]) lines.pop()
  const out: Line[][] = []
  let chunk: Line[] = []
  let chars = 0
  const close = () => {
    if (chunk.length) out.push(chunk)
    chunk = []
    chars = 0
  }
  lines.forEach((whole, i) => {
    if (line && i + 1 === line - LEAD_LINES) close()
    for (const [part, segment] of (whole.match(SEGMENT) ?? ['']).entries()) {
      if (chunk.length >= CHUNK_LINES || chars >= CHUNK_CHARS) close()
      chunk.push({ number: part ? null : i + 1, text: segment, hit: i + 1 === line })
      chars += segment.length
    }
  })
  close()
  return out
}
