import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Accessible, BDChrome, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { GestureRecognizerState, List, ListDataSource, PanGestureRecognizer, TapGestureRecognizer, Text, useSafeAreaInsets, View, type ListItem, type ListRenderers, type ViewRef, type ViewSpec } from 'nitro-ui-renderer'
import { commandOf } from '../core/ask'
import type { ClaudeInfo, Connection, Link, PendingRequest, Project, Server, Session } from '../core/contract'
import { DEMO_SERVER } from '../core/demo'
import { dashboardUrl, killChat } from '../core/newchat'
import { iconOf } from '../core/icons'
import type { Write } from '../core/outbox'
import { isBlocked, linkWords } from './chatChrome'
import { Avatar, Banner, Icon, SectionLabel, Tag, TITLE_INSET, useNow, useRowFill } from './kit'
import { listOrder, needsYou, stateOf } from './next'
import { openLink } from './rows/actions'
import { Press } from './rows/parts'
import { techGlyph, textScale, weight } from './rows/tokens'
import { color, motion, radius, space, type } from './theme'

export { listOrder, stateOf } from './next'

const NEW_CHAT = /^claude-chat-\d{6}-\d{4}/
const NAME_LENGTH = 18
const NOTICE = /^\s*(?:<task-notification>|\[Cross-session idle notice\])/
const PREVIEW_LENGTH = 160
const BOTTOM_INSET = 150
const KILL_WIDTH = 88
const FLING_SECONDS = 0.1
const LEAVE_MS = 350
const DROP_MS = 5000
const DOTS = [0, 1, 2]
const DOT_CYCLE = 1200
const DOT_DELAY = 160
const DOT_REST = 0.25

export const swipeOffset = (from: number, dx: number): number => Math.max(-KILL_WIDTH, Math.min(0, from + dx))

export const staysOpen = (offset: number, velocity: number): boolean => offset + velocity * FLING_SECONDS < -KILL_WIDTH / 2

export function dotLift(ms: number): number {
  const phase = (Math.max(0, ms) % DOT_CYCLE) / DOT_CYCLE
  return phase < 0.6 ? Math.sin((Math.PI * phase) / 0.6) ** 2 : 0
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

export type ChatData = {
  title: string
  where: string
  word: string
  tint: string
  preview: string
  age: string
  glyph: string
  org: string
  icon: string
  project: Project | null
  live: boolean
  need: boolean
  first: boolean
  last: boolean
  open: () => void
}
export type Kill = { busy: boolean; error: string; session?: Session; before?: string[]; gone?: boolean }
type SwipeData = {
  name: string
  swiped: boolean
  busy: boolean
  leaving: boolean
  error: string
  grab: () => void
  swipe: (open: boolean) => void
  kill: () => void
}
type Items = {
  banner: { words: string; retry: () => void; browser?: () => void }
  title: Record<string, never>
  empty: { loaded: boolean }
  org: { name: string }
  chat: ChatData & SwipeData
}

const askText = (ask: PendingRequest) => {
  const question = ask.questions?.[0]?.question
  if (question) return question
  if (ask.tool === 'ExitPlanMode') return String(ask.input?.plan ?? '').replace(/^[#\s]+/, '').split('\n')[0]
  return ask.tool && ask.input ? `${ask.tool}: ${commandOf(ask.tool, ask.input)}` : ask.what
}

const promptText = (prompt: string) => {
  const command = /<command-name>([^<]*)/.exec(prompt)?.[1]
  if (command) return `${command} ${/<command-args>([^<]*)/.exec(prompt)?.[1] ?? ''}`.trim()
  return prompt.replace(/<\/?pasted_content[^>]*(?:>|$)/g, '').trim()
}

const plainText = (markdown: string) =>
  markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)?/g, '$1')
    .replace(/(^|\n|[.:!?]\s)(?:\s*(?:>|[-*+]|\d+\.)(?=\s))+/g, '$1')
    .replace(/(^|\s)#{1,6}(?=\s)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/\|/g, ' ')
    .replace(/(^|\s):?-{3,}:?(?=\s|$)/g, '$1')
    .trim()

const askedText = (prompt: string) => {
  const text = NOTICE.test(prompt) ? '' : promptText(prompt)
  return text && `You: ${text}`
}

const previewOf = (claude: ClaudeInfo) =>
  ((claude.ask && askText(claude.ask)) || claude.limitText || askedText(claude.lastPrompt ?? '') || plainText(claude.lastMessage ?? ''))
    .slice(0, PREVIEW_LENGTH)
    .replace(/\s+/g, ' ')

export function chatData(session: Session, projects: Project[], { link, savedAt, now, open, first, last }: {
  link: Link
  savedAt: number | null
  now: number
  open: (name: string) => void
  first: boolean
  last: boolean
}): ChatData {
  const live = link === 'live'
  const claude = session.claude!
  const project = projects.find((p) => p.id === session.project) ?? null
  return {
    ...chatName(session, projects),
    ...stateOf(claude),
    preview: previewOf(claude),
    age: ageText(claude.status?.since ?? claude.since, live ? now : savedAt ?? now),
    glyph: techGlyph(project),
    org: project?.org ?? '',
    icon: iconOf(project) ?? '',
    project,
    live,
    need: needsYou(claude),
    first,
    last,
    open: () => open(session.name),
  }
}

export const leavingChats = (sessions: Session[], kills: ReadonlyMap<string, Kill>): Session[] =>
  [...kills.values()].flatMap(({ busy, session }) => (busy && session && !sessions.some(({ name }) => name === session.name) ? [session] : []))

export function settledKills(sessions: Session[], kills: ReadonlyMap<string, Kill>): ReadonlyMap<string, Kill> {
  const next = [...kills].flatMap(([name, kill]): [string, Kill][] => {
    const here = sessions.some((session) => session.name === name)
    if (here ? kill.gone : !kill.busy) return []
    return [[name, here || kill.gone ? kill : { ...kill, gone: true }]]
  })
  return next.length === kills.size && next.every(([name, kill]) => kills.get(name) === kill) ? kills : new Map(next)
}

const withLeaving = (sessions: Session[], leaving: Session[], kills: ReadonlyMap<string, Kill>) => {
  const before = ({ name }: Session) => kills.get(name)?.before ?? []
  const all = [...sessions]
  for (const session of [...leaving].sort((a, b) => before(a).length - before(b).length)) {
    all.splice(all.findLastIndex(({ name }) => before(session).includes(name)) + 1, 0, session)
  }
  return all
}

export function chatItems({ sessions, projects, loaded, link, savedAt, now, swiped, kills, open, grab, swipe, kill, retry, browser }: {
  sessions: Session[]
  projects: Project[]
  loaded: boolean
  link: Link
  savedAt: number | null
  now: number
  swiped: string | null
  kills: ReadonlyMap<string, Kill>
  open: (name: string) => void
  grab: (name: string) => void
  swipe: (name: string, open: boolean) => void
  kill: (name: string) => void
  retry: () => void
  browser?: () => void
}): ListItem<Items>[] {
  const leaving = leavingChats(sessions, kills)
  const chats = listOrder(withLeaving(sessions, leaving, kills), projects).map((session) => ({ session, org: projects.find((p) => p.id === session.project)?.org ?? '' }))
  const items: ListItem<Items>[] = []
  const banner = bannerOf(link, retry, browser)
  items.push({ type: 'title', key: 'title', data: {} })
  if (banner) items.push({ type: 'banner', key: 'banner', data: banner })
  if (chats.length === 0) items.push({ type: 'empty', key: 'empty', data: { loaded } })
  chats.forEach(({ session, org }, i) => {
    const first = chats[i - 1]?.org !== org
    const ending = kills.get(session.name)
    if (first) items.push({ type: 'org', key: `org:${org}`, data: { name: org || 'Other' } })
    items.push({
      type: 'chat',
      key: session.name,
      data: {
        ...chatData(session, projects, { link, savedAt, now, open, first, last: chats[i + 1]?.org !== org }),
        name: session.name,
        swiped: swiped === session.name,
        busy: ending?.busy ?? false,
        leaving: leaving.includes(session),
        error: ending?.error ?? '',
        grab: () => grab(session.name),
        swipe: (to) => swipe(session.name, to),
        kill: () => kill(session.name),
      },
    })
  })
  return items
}

export function bannerOf(link: Link, retry: () => void, browser?: () => void): { words: string; retry: () => void; browser?: () => void } | null {
  return isBlocked(link) ? { words: linkWords[link], retry, browser: link === 'unpaired' ? undefined : browser } : null
}

export function sameItem(before: { data: object }, after: { data: object }): boolean {
  const next = after.data as Record<string, unknown>
  return Object.entries(before.data).every(([key, value]) => typeof value === 'function' || (typeof value === 'object' && value !== null) || next[key] === value)
}

const cornersOf = (first: boolean, last: boolean) => ({
  cornerRadius: first || last ? radius.card : 0,
  maskedCorners: first === last ? undefined : first ? ['topLeft' as const, 'topRight' as const] : ['bottomLeft' as const, 'bottomRight' as const],
})

function Outline({ first, last }: { first: boolean; last: boolean }) {
  return (
    <View
      isUserInteractionEnabled={false}
      style={{ borderColor: color.line, cornerRadius: radius.card }}
      layout={{ position: 'absolute', left: 0, right: 0, top: first ? 0 : -radius.card, bottom: last ? 0 : -radius.card, borderWidth: 1 }}
    />
  )
}

export function ChatRow({ title, where, word, tint, preview, age, project, live, need, first, last, error, bare, open }: ChatData & { error?: string; bare?: boolean }) {
  const tap = useMemo(() => new TapGestureRecognizer(), [])
  const { fill, holds } = useRowFill()
  tap.onTap = () => open()
  const loud = live && need
  const corners = bare ? {} : cornersOf(first, last)
  const name = where.length > NAME_LENGTH ? `${where.slice(0, NAME_LENGTH - 1)}…` : where
  const second = error ? [<Text key="error" {...type.sub} color={color.red} numberOfLines={1} iosRenderer="core-text" layout={{ flexGrow: 1, flexShrink: 1 }}>{error}</Text>] : [
    loud ? null : <Text key="word" {...type.sub} fontWeight={weight('semibold')} color={live ? tint : color.dim} numberOfLines={1} iosRenderer="core-text">{word}</Text>,
    name ? <RichText key="where" runs={[{ text: name, code: true }]} size={type.monoSm.fontSize} lineHeight={type.sub.lineHeight} color={live ? color.muted : color.dim} isUserInteractionEnabled={false} /> : null,
    preview ? <Text key="preview" {...type.sub} color={color.dim} numberOfLines={1} iosRenderer="core-text" layout={{ flexGrow: 1, flexShrink: 1 }}>{preview}</Text> : null,
  ].filter((part) => part !== null)
  return (
    <View layout={{ paddingHorizontal: bare ? 0 : space.md }}>
      <Accessible label={[title, word, where, age].filter(Boolean).join(', ')} role="button" ripple={color.ripple} style={corners}>
        <View
          gestureRecognizers={[tap, ...holds]}
          style={{ background: fill ?? color.surface, ...corners }}
          layout={{ minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: 14, overflow: 'hidden' }}
        >
          {!bare && <Outline first={first} last={last} />}
          <Avatar project={project} size={36} state={{ word, tint }} live={live} />
          <View layout={{ flex: 1, alignSelf: 'stretch', justifyContent: 'center', gap: 3, paddingRight: 14, paddingVertical: space.sm }}>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: type.rowTitle.lineHeight }}>
              <Text {...type.rowTitle} color={live ? color.text : color.muted} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{title}</Text>
              {loud ? (
                <Tag word={word} color={tint} />
              ) : (
                <RichText runs={[{ text: age, code: true }]} size={type.monoSm.fontSize} lineHeight={type.monoSm.lineHeight} color={color.dim} isUserInteractionEnabled={false} />
              )}
            </View>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: type.sub.lineHeight * textScale(), overflow: 'hidden' }}>
              {second.flatMap((part, i) => (i ? [<Text key={`dot${i}`} {...type.sub} color={color.dim} numberOfLines={1} iosRenderer="core-text">·</Text>, part] : [part]))}
            </View>
            {!last && <View style={{ background: color.line }} layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 }} />}
          </View>
        </View>
      </Accessible>
    </View>
  )
}

function WaitDots({ tint }: { tint: string }) {
  const dots = useRef<(ViewRef | null)[]>([])
  const [still] = useState(() => BDChrome.reduceMotion())
  useEffect(() => {
    if (still) return
    const began = Date.now()
    let frame = 0
    const step = () => {
      dots.current.forEach((dot, i) => {
        if (!dot) return
        const lift = dotLift(Date.now() - began - i * DOT_DELAY)
        dot.opacity = DOT_REST + (1 - DOT_REST) * lift
        dot.setTranslation(0, -2 * lift, 0)
      })
      frame = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(frame)
  }, [still])
  return (
    <View layout={{ flexDirection: 'row', gap: space.xs }}>
      {DOTS.map((i) => (
        <View key={i} ref={(dot) => { dots.current[i] = dot }} style={{ background: tint, cornerRadius: 2.5, opacity: still ? 1 : DOT_REST }} layout={{ width: 5, height: 5 }} />
      ))}
    </View>
  )
}

export function SwipeRow(data: ChatData & SwipeData) {
  const { name, title, live, first, last, swiped, busy, leaving, grab, swipe, kill } = data
  const row = useRef<ViewRef>(null)
  const action = useRef<ViewRef>(null)
  const placed = useRef<string | null>(null)
  const start = useRef(0)
  const goal = useRef<number | null>(null)
  const spring = useRef<ReturnType<ViewSpec['animateSpring']> | null>(null)
  const pan = useMemo(() => new PanGestureRecognizer(), [])
  const place = (x: number) => {
    row.current?.setTranslation(x, 0, 0)
    action.current?.setTranslation(KILL_WIDTH + x, 0, 0)
  }
  const jump = (x: number) => {
    spring.current?.stopAnimation(true)
    spring.current = null
    place(x)
  }
  const settle = (x: number) => {
    goal.current = x
    if (BDChrome.reduceMotion() || !row.current) {
      jump(x)
      return
    }
    spring.current?.stopAnimation(true)
    spring.current = row.current.animateSpring(motion.spring, 1, () => place(x))
    spring.current.startAnimation()
  }
  pan.gestureRecognizerShouldBegin = (_, view) => {
    const { x, y } = pan.velocity(view)
    return Math.abs(x) > Math.abs(y) && !leaving && (swiped || (live && x < 0))
  }
  pan.onPan = ({ state }, view) => {
    if (state === GestureRecognizerState.Began) {
      start.current = swiped ? -KILL_WIDTH : 0
      grab()
    }
    const offset = swipeOffset(start.current, pan.translation(view).x)
    if (state === GestureRecognizerState.Began || state === GestureRecognizerState.Changed) {
      goal.current = null
      jump(offset)
      return
    }
    const open = state === GestureRecognizerState.Ended ? staysOpen(offset, pan.velocity(view).x) : swiped
    settle(open ? -KILL_WIDTH : 0)
    if (open === swiped) return
    if (open) BDChrome.haptic('light')
    swipe(open)
  }
  useLayoutEffect(() => {
    const x = swiped ? -KILL_WIDTH : 0
    const same = placed.current === name
    placed.current = name
    if (!same) {
      goal.current = x
      jump(x)
      return
    }
    // The list commits its rows with animations off, so a spring started here would end at once.
    const timer = setTimeout(() => {
      if (leaving) settle(-(row.current?.getFrameInWindow().width ?? 0) - KILL_WIDTH)
      else if (goal.current !== null && goal.current !== x) settle(x)
    })
    return () => clearTimeout(timer)
  }, [name, swiped, leaving])
  return (
    <View gestureRecognizers={[pan]} layout={{ paddingHorizontal: space.md }}>
      <View style={{ background: color.surface, ...cornersOf(first, last) }} layout={{ overflow: 'hidden' }}>
        <View ref={action} layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, width: KILL_WIDTH }}>
          <Accessible label={`Kill ${title}`} role="button" hidden={!swiped} disabled={busy} layout={{ flex: 1 }}>
            <Press onTap={swiped && !busy ? kill : undefined} layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              {busy ? <WaitDots tint={color.cyan} /> : <Text {...type.rowTitle} color={color.red} numberOfLines={1} iosRenderer="core-text">Kill</Text>}
              <View style={{ background: color.line }} layout={{ position: 'absolute', left: 0, top: space.md, bottom: space.md, width: 1 }} />
              {!last && <View style={{ background: color.line }} layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 }} />}
            </Press>
          </Accessible>
        </View>
        <View ref={row}>
          <ChatRow {...data} bare />
        </View>
        <Outline first={first} last={last} />
      </View>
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
  chat: ({ item }) => <SwipeRow {...item.data} />,
}

const createSource = () =>
  new ListDataSource<Items>({
    isContentEqualByType: { banner: sameItem, title: sameItem, empty: sameItem, org: sameItem, chat: sameItem },
  })

export function Chats({ connection, server, write, onOpen }: { connection: Connection; server: Server; write: Write; onOpen: (name: string) => void }) {
  const safe = useSafeAreaInsets()
  const state = useSyncExternalStore(connection.subscribe, connection.state)
  const sessions = useSyncExternalStore(connection.subscribe, connection.sessions)
  const link = useSyncExternalStore(connection.subscribe, connection.link)
  const savedAt = useSyncExternalStore(connection.subscribe, connection.savedAt)
  const [source] = useState(createSource)
  const [swiped, setSwiped] = useState<string | null>(null)
  const [kills, setKills] = useState<ReadonlyMap<string, Kill>>(() => new Map())
  const now = useNow(5000)
  const leaving = leavingChats(sessions, kills).map(({ name }) => name).join('\n')
  const left = useRef('')
  const latest = useRef({ swiped, kills, link, onOpen })
  latest.current = { swiped, kills, link, onOpen }

  if (swiped && !sessions.some((session) => session.name === swiped)) setSwiped(null)
  const settled = settledKills(sessions, kills)
  if (settled !== kills) setKills(settled)

  const mark = (name: string, state: Kill | null) =>
    setKills((known) => new Map([...known].filter(([one]) => one !== name).concat(state ? [[name, state]] : [])))
  const forget = (name: string) => {
    if (latest.current.kills.get(name)?.error) mark(name, null)
  }
  const open = (name: string) => {
    setSwiped(null)
    if (latest.current.swiped) return
    forget(name)
    latest.current.onOpen(name)
  }
  const grab = (name: string) => setSwiped((known) => (known === name ? known : null))
  const swipe = (name: string, to: boolean) => {
    setSwiped((known) => (to ? name : known === name ? null : known))
    if (to) forget(name)
  }
  const kill = (name: string) => {
    if (latest.current.kills.get(name)?.busy) return
    const at = sessions.findIndex((session) => session.name === name)
    const ending = { busy: true, error: '', session: sessions[at], before: sessions.slice(0, at).map((session) => session.name) }
    mark(name, ending)
    void killChat(write, latest.current.link, name).then((result) => {
      BDChrome.haptic(result.ok ? 'success' : 'warning')
      if (result.ok) {
        setTimeout(() => setKills((known) => (known.get(name) === ending ? new Map([...known].filter(([one]) => one !== name)) : known)), DROP_MS)
        return
      }
      mark(name, { busy: false, error: result.error })
      setSwiped((known) => (known === name ? null : known))
    })
  }

  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => setKills((known) => new Map([...known].filter(([name]) => !leaving.split('\n').includes(name)))), LEAVE_MS)
    return () => clearTimeout(timer)
  }, [leaving])

  useLayoutEffect(() => {
    const closes = left.current !== '' && left.current !== leaving && !BDChrome.reduceMotion()
    left.current = leaving
    source.replaceData(
      chatItems({
        sessions,
        projects: state?.projects ?? [],
        loaded: state !== null,
        link,
        savedAt,
        now,
        swiped,
        kills,
        open,
        grab,
        swipe,
        kill,
        retry: connection.retry,
        browser: server.url === DEMO_SERVER.url ? undefined : () => openLink(dashboardUrl(server)),
      }),
      closes,
    )
  })

  return (
    <List
      dataSource={source}
      renderers={renderers}
      contentPadding={{ top: safe.top + TITLE_INSET, bottom: BOTTOM_INSET, left: safe.left, right: safe.right }}
      layout={{ flex: 1 }}
    />
  )
}

