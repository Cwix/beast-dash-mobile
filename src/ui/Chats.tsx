import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Accessible, BDChrome, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { Platform } from 'nitro-ui-core'
import {
  GestureRecognizerState, List, ListDataSource, LongPressGestureRecognizer, TapGestureRecognizer, Text, useSafeAreaInsets, View,
  type ListItem, type ListRenderers, type ViewSpec,
} from 'nitro-ui-renderer'
import { commandOf } from '../core/ask'
import type { Connection, Link, PendingRequest, Project, Server, Session } from '../core/contract'
import { DEMO_SERVER } from '../core/demo'
import { dashboardUrl } from '../core/newchat'
import { Avatar, Banner, BottomFade, DemoMark, IconButton, LiveCapsule, NextCapsule, PillButton, SectionLabel, Tag, TOP_INSET, TopItems } from './kit'
import { listOrder, needsYou, nextWaiting, stateOf, type ChatInfo } from './next'
import { openLink } from './rows/actions'
import { Button, Label } from './rows/parts'
import { techGlyph, weight } from './rows/tokens'
import { color, motion, radius, size, space, TOUCH, type } from './theme'

export { listOrder, stateOf } from './next'

const NEW_CHAT = /^claude-chat-\d{6}-\d{4}/
const NAME_LENGTH = 18
const PREVIEW_LENGTH = 160
const BOTTOM_INSET = 150

const android = Platform.OS === 'android'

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

type ChatData = {
  title: string
  where: string
  word: string
  tint: string
  preview: string
  age: string
  glyph: string
  org: string
  project: Project | null
  live: boolean
  need: boolean
  first: boolean
  last: boolean
  open: () => void
}
type Items = {
  banner: { words: string; retry: () => void; browser?: () => void }
  title: Record<string, never>
  empty: { loaded: boolean }
  org: { name: string }
  chat: ChatData
}

const askText = (ask: PendingRequest) => {
  const question = ask.questions?.[0]?.question
  if (question) return question
  if (ask.tool === 'ExitPlanMode') return String(ask.input?.plan ?? '').replace(/^[#\s]+/, '').split('\n')[0]
  return ask.tool && ask.input ? `${ask.tool}: ${commandOf(ask.tool, ask.input)}` : ask.what
}

const previewOf = (claude: ChatInfo) =>
  ((claude.ask && askText(claude.ask)) || claude.limitText || (claude.lastPrompt ? `You: ${claude.lastPrompt}` : claude.lastMessage) || '')
    .slice(0, PREVIEW_LENGTH)
    .replace(/\s+/g, ' ')

export function chatItems({ sessions, projects, loaded, link, savedAt, now, open, retry, browser }: {
  sessions: Session[]
  projects: Project[]
  loaded: boolean
  link: Link
  savedAt: number | null
  now: number
  open: (name: string) => void
  retry: () => void
  browser?: () => void
}): ListItem<Items>[] {
  const live = link === 'live'
  const blocked = link === 'unpaired' || link === 'app-too-old' || link === 'server-too-old'
  const chats = listOrder(sessions, projects).map((session) => {
    const project = projects.find((p) => p.id === session.project) ?? null
    return { session, project, org: project?.org ?? '' }
  })
  const items: ListItem<Items>[] = []
  if (blocked) items.push({ type: 'banner', key: 'banner', data: { words: linkWords[link], retry, browser: link === 'unpaired' ? undefined : browser } })
  items.push({ type: 'title', key: 'title', data: {} })
  if (chats.length === 0) items.push({ type: 'empty', key: 'empty', data: { loaded } })
  chats.forEach(({ session, project, org }, i) => {
    const claude = session.claude as ChatInfo
    const first = chats[i - 1]?.org !== org
    if (first) items.push({ type: 'org', key: `org:${org}`, data: { name: org || 'Other' } })
    items.push({
      type: 'chat',
      key: session.name,
      data: {
        ...chatName(session, projects),
        ...stateOf(claude),
        preview: previewOf(claude),
        age: ageText(claude.status?.since ?? claude.since, live ? now : savedAt ?? now),
        glyph: techGlyph(project),
        org,
        project,
        live,
        need: needsYou(claude),
        first,
        last: chats[i + 1]?.org !== org,
        open: () => open(session.name),
      },
    })
  })
  return items
}

export function sameItem(before: { data: object }, after: { data: object }): boolean {
  const next = after.data as Record<string, unknown>
  return Object.entries(before.data).every(([key, value]) => typeof value === 'function' || (typeof value === 'object' && value !== null) || next[key] === value)
}

function useRowFill() {
  const [down, setDown] = useState(false)
  const hold = useMemo(() => {
    const recognizer = new LongPressGestureRecognizer()
    const start = { x: 0, y: 0 }
    const spot = (view: ViewSpec) => {
      const at = recognizer.location(view)
      const frame = view.getFrameInWindow()
      return { x: frame.x + at.x, y: frame.y + at.y }
    }
    recognizer.minimumPressDuration = motion.pressFill
    recognizer.shouldRecognizeSimultaneouslyWith = () => true
    recognizer.onLongPress = ({ state }, view) => {
      if (state === GestureRecognizerState.Began) {
        Object.assign(start, spot(view))
        setDown(true)
      } else if (state !== GestureRecognizerState.Changed || Math.hypot(spot(view).x - start.x, spot(view).y - start.y) > 8) {
        setDown(false)
      }
    }
    return recognizer
  }, [])
  return { down, hold }
}

function ChatRow({ title, where, word, tint, preview, age, project, live, need, first, last, open }: ChatData) {
  const tap = useMemo(() => new TapGestureRecognizer(), [])
  const { down, hold } = useRowFill()
  tap.onTap = () => open()
  const loud = live && need
  const corners = {
    cornerRadius: first || last ? radius.card : 0,
    maskedCorners: first === last ? undefined : first ? ['topLeft' as const, 'topRight' as const] : ['bottomLeft' as const, 'bottomRight' as const],
  }
  const name = where.length > NAME_LENGTH ? `${where.slice(0, NAME_LENGTH - 1)}…` : where
  const second = [
    loud ? null : <Text key="word" {...type.sub} fontWeight={weight('semibold')} color={live ? tint : color.dim}>{word}</Text>,
    name ? <RichText key="where" runs={[{ text: name, code: true }]} size={type.monoSm.fontSize} lineHeight={type.sub.lineHeight} color={live ? color.muted : color.dim} isUserInteractionEnabled={false} /> : null,
    preview ? <Text key="preview" {...type.sub} color={color.dim} numberOfLines={1} layout={{ flexShrink: 1 }}>{preview}</Text> : null,
  ].filter((part) => part !== null)
  return (
    <View layout={{ paddingHorizontal: space.md }}>
      <Accessible label={[title, word, where, age].filter(Boolean).join(', ')} role="button" ripple={color.ripple} style={corners}>
        <View
          gestureRecognizers={android ? [tap] : [tap, hold]}
          style={{ background: down ? color.fill : loud ? color.surface3 : color.surface, ...corners }}
          layout={{ minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: 14, overflow: 'hidden' }}
        >
          <View
            isUserInteractionEnabled={false}
            style={{ borderColor: color.line, cornerRadius: radius.card }}
            layout={{ position: 'absolute', left: 0, right: 0, top: first ? 0 : -radius.card, bottom: last ? 0 : -radius.card, borderWidth: 1 }}
          />
          {loud && <View style={{ background: tint }} layout={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 }} />}
          <Avatar project={project} size={36} state={{ word, tint }} live={live} />
          <View layout={{ flex: 1, alignSelf: 'stretch', justifyContent: 'center', gap: 3, paddingRight: 14, paddingVertical: space.sm }}>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: type.rowTitle.lineHeight }}>
              <Text {...type.rowTitle} color={live ? color.text : color.muted} numberOfLines={1} layout={{ flex: 1 }}>{title}</Text>
              {loud ? (
                <Tag word={word} color={tint} />
              ) : (
                <RichText runs={[{ text: age, code: true }]} size={type.monoSm.fontSize} lineHeight={type.monoSm.lineHeight} color={color.dim} isUserInteractionEnabled={false} />
              )}
            </View>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: type.sub.lineHeight, overflow: 'hidden' }}>
              {second.flatMap((part, i) => (i ? [<Text key={`dot${i}`} {...type.sub} color={color.dim}>·</Text>, part] : [part]))}
            </View>
            {!last && <View style={{ background: color.line }} layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 }} />}
          </View>
        </View>
      </Accessible>
    </View>
  )
}

const renderers: ListRenderers<Items> = {
  banner: ({ item }) => <Banner words={item.data.words} onRetry={item.data.retry} onBrowser={item.data.browser} />,
  title: () => (
    <Accessible label="Chats" role="header">
      <View layout={{ paddingHorizontal: space.lg }}>
        <Text {...type.display} color={color.text}>Chats</Text>
      </View>
    </Accessible>
  ),
  empty: ({ item }) => (
    <View layout={{ paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.xs }}>
      {item.data.loaded ? (
        <>
          <Text {...type.headline} color={color.text}>No chats yet</Text>
          <Text {...type.body} color={color.dim}>Start one with New chat.</Text>
        </>
      ) : (
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Spinner color={color.dim} size={20} lineWidth={2} animating />
          <Text {...type.body} color={color.dim} layout={{ flexShrink: 1 }}>Waiting for the server…</Text>
        </View>
      )}
    </View>
  ),
  org: ({ item }) => <SectionLabel title={item.data.name} />,
  chat: ({ item }) => <ChatRow {...item.data} />,
}

const createSource = () =>
  new ListDataSource<Items>({
    isContentEqualByType: { banner: sameItem, title: sameItem, empty: sameItem, org: sameItem, chat: sameItem },
  })

export function Chats({ connection, server, onOpen, onNewChat, onSettings, onLeaveDemo }: {
  connection: Connection
  server: Server
  onOpen: (name: string) => void
  onNewChat: () => void
  onSettings: () => void
  onLeaveDemo?: () => void
}) {
  const safe = useSafeAreaInsets()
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
  const waiting = nextWaiting(sessions, projects)

  useLayoutEffect(() => {
    source.replaceData(
      chatItems({
        sessions,
        projects,
        loaded: state !== null,
        link,
        savedAt,
        now,
        open: onOpen,
        retry: connection.retry,
        browser: server.url === DEMO_SERVER.url ? undefined : () => openLink(dashboardUrl(server)),
      }),
    )
  })

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1 }}>
      <List
        dataSource={source}
        renderers={renderers}
        contentPadding={{ top: safe.top + TOP_INSET, bottom: BOTTOM_INSET, left: safe.left, right: safe.right }}
        layout={{ flex: 1 }}
      />
      <TopItems screen="other">
        {onLeaveDemo ? <DemoMark onLeave={onLeaveDemo} /> : <LiveCapsule link={link} savedAt={savedAt} mark />}
        <View layout={{ flex: 1 }} />
        <NextCapsule
          count={link === 'live' ? waiting.count : 0}
          word="waiting"
          onPress={() => {
            BDChrome.haptic('light')
            if (waiting.name !== null) onOpen(waiting.name)
          }}
        />
        <IconButton icon="sliders" label="Settings" onPress={onSettings} />
      </TopItems>
      <BottomFade />
      <View layout={{ position: 'absolute', right: safe.right + space.lg, bottom: safe.bottom + space.md }}>
        <PillButton title="New chat" kind="primary" size={56} icon="plus" onPress={onNewChat} />
      </View>
    </View>
  )
}
