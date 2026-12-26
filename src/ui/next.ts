import type { ClaudeInfo, ClaudeState, Project, Session } from '../core/contract'
import { stateColor } from './rows/tokens'

type Status = { key?: string; since?: number | null; agents?: number; commands?: number; queued?: number }
export type ChatInfo = ClaudeInfo & { status?: Status | null }

const fallbackKeys: Record<ClaudeState, string> = {
  working: 'working',
  background: 'waiting',
  permission: 'permission',
  'needs-you': 'done',
  error: 'error',
  limit: 'limit',
  idle: 'idle',
  ended: 'ended',
  unknown: 'unknown',
}

const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

export function stateOf(claude: ClaudeInfo): { word: string; tint: string } {
  const status = (claude as ChatInfo).status
  const looks: Record<string, [string, string]> = {
    permission: ['Allow', stateColor.permission],
    question: ['Answer', stateColor.needsYou],
    limit: ['Limit', stateColor.limit],
    error: ['Failed', stateColor.error],
    working: ['Working', stateColor.working],
    agents: [counted(status?.agents ?? 1, 'agent'), stateColor.background],
    command: [(status?.commands ?? 1) > 1 ? `${status?.commands} commands` : 'Command', stateColor.background],
    waiting: [status?.queued ? 'Queued' : 'Waiting', stateColor.wait],
    stopped: ['Stopped', stateColor.stopped],
    done: ['Done', stateColor.done],
    idle: ['Idle', stateColor.idle],
    ended: ['Ended', stateColor.idle],
  }
  const [word, tint] = looks[status?.key ?? (claude.state === 'permission' && claude.ask?.kind === 'question' ? 'question' : fallbackKeys[claude.state]) ?? 'unknown'] ?? ['—', stateColor.idle]
  return { word, tint }
}

export function listOrder(sessions: Session[], projects: Project[]): Session[] {
  const orgs = new Map<string, Map<string, Session[]>>()
  for (const session of sessions) {
    if (!session.claude) continue
    const project = projects.find((p) => p.id === session.project)
    const org = project?.org ?? ''
    const groups = orgs.get(org) ?? new Map<string, Session[]>()
    const key = project?.id ?? session.name
    groups.set(key, [...(groups.get(key) ?? []), session])
    orgs.set(org, groups)
  }
  return [...orgs]
    .sort(([a], [b]) => (a && b ? a.localeCompare(b) : a ? -1 : b ? 1 : 0))
    .flatMap(([, groups]) => [...groups.values()].flat())
}

export function needsYou(claude: ClaudeInfo): boolean {
  const { tint } = stateOf(claude)
  return tint === stateColor.permission || tint === stateColor.needsYou
}

export function nextWaiting(sessions: Session[], projects: Project[], except?: string): { count: number; name: string | null } {
  const ordered = listOrder(sessions, projects)
  const from = ordered.findIndex((session) => session.name === except) + 1
  const waiting = [...ordered.slice(from), ...ordered.slice(0, from)].filter((session) => session.name !== except && needsYou(session.claude!))
  return { count: waiting.length, name: waiting[0]?.name ?? null }
}
