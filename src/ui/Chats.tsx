import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { List, ListDataSource, View, type ListRenderers } from 'nitro-ui-renderer'
import type { ClaudeInfo, ClaudeState, Connection, Link, Project, Server, Session } from '../core/contract'
import { DEMO_SERVER } from '../core/demo'
import { dashboardUrl } from '../core/newchat'
import { KeyboardInset } from './KeyboardInset'
import { openLink } from './rows/actions'
import { Button, Label, Press } from './rows/parts'
import { color, radius, size, space, stateColor, TOUCH } from './theme'

type Status = { key?: string; since?: number | null; agents?: number; commands?: number; queued?: number }
type ChatInfo = ClaudeInfo & { status?: Status | null }

const NEW_CHAT = /^claude-chat-\d{6}-\d{4}/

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

export function ageText(since: number | null | undefined, now: number): string {
  if (!since) return ''
  const seconds = Math.max(0, Math.floor((now - since) / 1000))
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  return `${Math.floor(seconds / 86400)}d`
}

export function chatName(session: Session, projects: Project[]): { title: string; where: string } {
  const claude = session.claude
  const project = projects.find((p) => p.id === session.project)?.name ?? session.cwd?.split('/').pop() ?? session.name
  if (NEW_CHAT.test(session.name)) return { title: claude?.label || claude?.title || claude?.firstPrompt || 'New chat', where: '' }
  const title = claude?.title?.toLowerCase().startsWith(project.toLowerCase())
    ? claude.title.slice(project.length).replace(/^[\s:·—–-]+/, '')
    : claude?.title
  const own = claude?.label || title
  return own ? { title: own, where: project } : { title: project, where: '' }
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

const linkWords: Record<Link, string> = {
  connecting: 'Connecting…',
  live: 'Live',
  stale: 'Connecting… showing saved data',
  offline: 'Offline',
  unpaired: 'Not paired',
  'app-too-old': 'Update the app',
  'server-too-old': 'Update the server',
}

export function LinkLine({ link, savedAt, server, session, onRetry, children }: {
  link: Link
  savedAt: number | null
  server: Server
  session?: string
  onRetry: () => void
  children?: ReactNode
}) {
  const outdated = link === 'app-too-old' || link === 'server-too-old'
  const saved = link !== 'live' && savedAt ? `saved ${new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''
  return (
    <View layout={{ paddingHorizontal: space.lg }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: TOUCH }}>
        <View layout={{ flex: 1 }}>
          <Label tint={outdated ? color.red : color.dim}>{[linkWords[link], saved].filter(Boolean).join(' · ')}</Label>
        </View>
        {children}
      </View>
      {outdated && (
        <View layout={{ flexDirection: 'row', gap: space.sm }}>
          <Button title="Try again" onTap={onRetry} />
          {server.url !== DEMO_SERVER.url && <Button title="Open in browser" onTap={() => openLink(dashboardUrl(server, session))} />}
        </View>
      )}
    </View>
  )
}

export function DemoBar({ onLeave }: { onLeave: () => void }) {
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, minHeight: TOUCH }}>
      <View layout={{ flex: 1 }}>
        <Label fontSize={size.md} tint={color.amber} weight="semibold">Demo</Label>
      </View>
      <Button title="Leave demo" onTap={onLeave} />
    </View>
  )
}

type ChatItem = { title: string; detail: string; word: string; tint: string; dot: string; age: string; open: () => void }
type Items = { chat: ChatItem }

const renderers: ListRenderers<Items> = {
  chat: ({ item }) => (
    <View layout={{ paddingHorizontal: space.md, paddingVertical: space.xs }}>
      <Press
        onTap={item.data.open}
        style={{ background: color.card, cornerRadius: radius.lg }}
        layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.md, paddingVertical: space.sm }}
      >
        <View style={{ background: item.data.dot, cornerRadius: radius.pill }} layout={{ width: 9, height: 9 }} />
        <View layout={{ flex: 1, gap: space.xs }}>
          <Label fontSize={size.lg} tint={color.text} weight="medium" lines={1}>{item.data.title}</Label>
          {item.data.detail ? <Label lines={1}>{item.data.detail}</Label> : null}
        </View>
        <View layout={{ alignItems: 'flex-end', gap: space.xs }}>
          <Label tint={item.data.tint} weight="medium">{item.data.word}</Label>
          <Label fontSize={size.xs}>{item.data.age}</Label>
        </View>
      </Press>
    </View>
  ),
}

const createSource = () =>
  new ListDataSource<Items>({
    isContentEqualByType: {
      chat: (before, after) =>
        before.data.title === after.data.title &&
        before.data.detail === after.data.detail &&
        before.data.word === after.data.word &&
        before.data.tint === after.data.tint &&
        before.data.dot === after.data.dot &&
        before.data.age === after.data.age,
    },
  })

export function Chats({ connection, server, onOpen, onNewChat, onSettings, onLeaveDemo }: {
  connection: Connection
  server: Server
  onOpen: (name: string) => void
  onNewChat: () => void
  onSettings: () => void
  onLeaveDemo?: () => void
}) {
  const state = useSyncExternalStore(connection.subscribe, connection.state)
  const sessions = useSyncExternalStore(connection.subscribe, connection.sessions)
  const link = useSyncExternalStore(connection.subscribe, connection.link)
  const savedAt = useSyncExternalStore(connection.subscribe, connection.savedAt)
  const [source] = useState(createSource)
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [])

  const projects = state?.projects ?? []
  const ordered = listOrder(sessions, projects)

  useLayoutEffect(() => {
    source.replaceData(
      ordered.flatMap((session) => {
        const claude = session.claude
        if (!claude) return []
        const { title, where } = chatName(session, projects)
        const { word, tint } = stateOf(claude)
        const live = link === 'live'
        const data = {
          title,
          detail: where,
          word,
          tint: live ? tint : color.dim,
          dot: live ? tint : color.dim,
          age: ageText((claude as ChatInfo).status?.since ?? claude.since, live ? now : savedAt ?? now),
          open: () => onOpen(session.name),
        }
        return [{ type: 'chat' as const, key: session.name, data }]
      }),
    )
  })

  return (
    <KeyboardInset keyboard={false}>
      {onLeaveDemo && <DemoBar onLeave={onLeaveDemo} />}
      <LinkLine link={link} savedAt={savedAt} server={server} onRetry={connection.retry}>
        <Button title="New chat" onTap={onNewChat} />
        <Button title="Settings" onTap={onSettings} />
      </LinkLine>
      {ordered.length === 0 && (
        <View layout={{ padding: space.lg }}>
          <Label fontSize={size.md}>{state ? 'No chats yet' : 'Waiting for the server…'}</Label>
        </View>
      )}
      <List dataSource={source} renderers={renderers} layout={{ flex: 1 }} />
    </KeyboardInset>
  )
}
