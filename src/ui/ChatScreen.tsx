import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Accessible, BDChrome, Spinner } from 'app-bdchrome'
import { Keyboard, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import type { Api } from '../core/api'
import type { Asks } from '../core/ask'
import type { Attachments } from '../core/attachments'
import type { Chat, Connection, Ports, Server } from '../core/contract'
import { DEMO_SERVER } from '../core/demo'
import type { Dictation } from '../core/dictation'
import { dashboardUrl } from '../core/newchat'
import type { Outbox, WriteResult } from '../core/outbox'
import { removedRowsOf, rowsOf } from '../core/rows'
import type { Pickers } from './Attachments'
import { type Chrome, chromeOf, composerHeight, onComposerHeight } from './chatChrome'
import { ChatList } from './ChatList'
import { chatName } from './Chats'
import { Chip, Composer, Measured } from './Composer'
import { KeyboardInset } from './KeyboardInset'
import { Appear, Banner, BottomFade, DemoMark, Icon, IconButton, NextCapsule, PillButton, TitleCapsule, TOP_INSET, TopItems } from './kit'
import { nextWaiting } from './next'
import { rowRenderers, type RowActions } from './rows'
import { openLink } from './rows/actions'
import { Ask, type AskActions } from './rows/Ask'
import { Press } from './rows/parts'
import { color, radius, space, TOUCH, type } from './theme'

function ToEnd({ working, onPress }: { working: boolean; onPress: () => void }) {
  const safe = useSafeAreaInsets()
  const composer = useSyncExternalStore(onComposerHeight, composerHeight)
  return (
    <View layout={{ position: 'absolute', right: safe.right + 14, bottom: composer + space.lg }}>
      <Appear>
        <IconButton icon="arrow-down" label="Jump to latest" onPress={onPress} />
        {working && (
          <View isUserInteractionEnabled={false} style={{ background: color.bg, cornerRadius: radius.pill }} layout={{ position: 'absolute', top: 0, right: 0, width: 14, height: 14, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ background: color.cyan, cornerRadius: radius.pill }} layout={{ width: 10, height: 10 }} />
          </View>
        )}
      </Appear>
    </View>
  )
}

function Middle({ show, error, onRetry }: { show: Chrome['middle']; error: string | null; onRetry: () => void }) {
  if (show === null) return null
  return (
    <View isUserInteractionEnabled={show === 'error'} layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.xxl }}>
      {show === 'loading' && <Spinner color={color.cyan} size={20} lineWidth={2} animating />}
      {show === 'loading' && <Text {...type.sub} color={color.dim}>Loading…</Text>}
      {show === 'empty' && <Text {...type.body} color={color.dim}>Say what you need.</Text>}
      {show === 'error' && <Icon name="alert" size={24} color={color.red} />}
      {show === 'error' && <Text {...type.body} color={color.text} textAlign="center">{error ?? ''}</Text>}
      {show === 'error' && <PillButton title="Try again" kind="secondary" size={44} onPress={onRetry} />}
    </View>
  )
}

const REMOVED_AFTER_MS = 10_000

function useRemoved(missing: boolean): boolean {
  const [removed, setRemoved] = useState(false)
  useEffect(() => {
    if (!missing) {
      setRemoved(false)
      return
    }
    const timer = setTimeout(() => setRemoved(true), REMOVED_AFTER_MS)
    return () => clearTimeout(timer)
  }, [missing])
  return missing && removed
}

function Removed({ draft, copy, onBack }: { draft: string; copy: (text: string) => void; onBack: () => void }) {
  const safe = useSafeAreaInsets()
  const [copied, setCopied] = useState(false)
  return (
    <Measured>
      <View layout={{ paddingLeft: safe.left + space.md, paddingRight: safe.right + space.md, paddingBottom: 6 }}>
        <View
          style={{ background: color.surface2, borderColor: color.line2, cornerRadius: radius.card }}
          layout={{ borderWidth: 1, padding: space.lg, gap: space.md }}
        >
          <Text {...type.rowTitle} color={color.text} textAlign="center">This chat no longer exists</Text>
          {draft.trim() !== '' && (
            <>
              <Text {...type.caption} color={color.dim}>Not sent</Text>
              <Text {...type.body} color={color.muted} numberOfLines={4} ellipsizeMode="tail">{draft}</Text>
              <PillButton
                title={copied ? 'Copied' : 'Copy message'}
                kind="secondary"
                size={44}
                onPress={() => {
                  copy(draft)
                  setCopied(true)
                }}
              />
            </>
          )}
          <PillButton title="Back to chats" kind="primary" size={44} onPress={onBack} />
        </View>
      </View>
    </Measured>
  )
}

function UnderItems({ banner, chip, error, onRetry, onBrowser, onOlder }: {
  banner: string | null
  chip: Chrome['chip']
  error: string | null
  onRetry: () => void
  onBrowser?: () => void
  onOlder: () => void
}) {
  const safe = useSafeAreaInsets()
  if (banner === null && chip === null) return null
  return (
    <View isUserInteractionEnabled={banner !== null || chip === 'failed'} layout={{ position: 'absolute', top: safe.top + space.xs + TOUCH, left: safe.left, right: safe.right }}>
      {banner !== null ? (
        <Banner words={banner} onRetry={onRetry} onBrowser={onBrowser} />
      ) : (
        <View layout={{ alignItems: 'center', paddingTop: space.xs, paddingHorizontal: space.md }}>
          <Appear key={chip}>
            {chip === 'failed' ? (
              <Accessible label="Couldn't load earlier messages · Try again" role="button" ripple={color.ripple} style={{ cornerRadius: radius.bubble }}>
                <Press onTap={onOlder} layout={{ minHeight: TOUCH, justifyContent: 'center' }}>
                  <Chip words="Couldn't load earlier messages · Try again" tall />
                </Press>
              </Accessible>
            ) : (
              <View layout={{ minHeight: TOUCH, justifyContent: 'center' }}>
                <Chip words={chip === 'error' ? error ?? '' : 'Loading earlier messages…'} tall busy={chip === 'loading'} alert={chip === 'error'} />
              </View>
            )}
          </Appear>
        </View>
      )}
    </View>
  )
}

export function ChatScreen({ name, ports, server, connection, chat, api, outbox, asks, attachments, dictation, media, copy, onTitle, onBack, onMenu, onNext, onLeaveDemo }: {
  name: string
  ports: Ports
  server: Server
  connection: Connection
  chat: Chat
  api: Api
  outbox: Outbox
  asks: Asks
  attachments: Attachments
  dictation: Dictation
  media: Pickers
  copy: (text: string) => void
  onTitle: (title: string) => void
  onBack: () => void
  onMenu: () => void
  onNext: (name: string) => void
  onLeaveDemo?: () => void
}) {
  const safe = useSafeAreaInsets()
  const state = useSyncExternalStore(chat.subscribe, chat.state)
  const sessions = useSyncExternalStore(connection.subscribe, connection.sessions)
  const dash = useSyncExternalStore(connection.subscribe, connection.state)
  const [following, setFollowing] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)
  const feed = useMemo(() => {
    let latest = rowsOf(chat.state())
    return {
      rows: () => latest,
      subscribe: (fn: () => void) =>
        chat.subscribe(() => {
          latest = rowsOf(chat.state())
          fn()
        }),
    }
  }, [chat])
  const latest = useSyncExternalStore(feed.subscribe, feed.rows)

  useEffect(() => {
    chat.open()
    return () => {
      chat.close()
      Keyboard.dismiss()
    }
  }, [chat])

  const session = sessions.find((s) => s.name === name)
  const projects = dash?.projects ?? []
  const removed = useRemoved(dash !== null && !session && connection.link() === 'live' && state.link !== 'live')
  const rows = useMemo(() => (removed ? removedRowsOf(state) : latest), [removed, state, latest])
  const [seen, setSeen] = useState<string | null>(null)
  const current = session ? chatName(session, projects).title : null
  const title = current ?? seen ?? 'Chat'
  const next = nextWaiting(sessions, projects, name)
  const { banner, middle, chip, right, toEnd } = chromeOf({ state, removed, rows: rows.length, following, demo: !!onLeaveDemo, waiting: next.count })

  useEffect(() => onTitle(title), [title])
  useEffect(() => {
    if (current !== null) setSeen(current)
  }, [current])

  const renderers = useMemo(() => {
    const run = (work: Promise<WriteResult>) => {
      setNotice(null)
      work.then((result) => {
        if (!result.ok) setNotice(result.error)
      })
    }
    const askActions: AskActions = {
      draft: (rid) => asks.draft(name, rid),
      setDraft: (rid, draft) => asks.setDraft(name, rid, draft),
      answer: (rid, decision, answers, message) => chat.answer(rid, decision, answers, message),
      openInBrowser: () => {
        if (!onLeaveDemo) openLink(dashboardUrl(server, name))
      },
    }
    const actions: RowActions = {
      copy,
      async loadImage(path) {
        const response = await ports.http({ method: 'GET', url: api.imageUrl(path), headers: api.headers() })
        if (response.status !== 200) throw new Error(`Image failed (HTTP ${response.status})`)
        const chunks: Uint8Array[] = []
        for await (const chunk of response.stream()) chunks.push(chunk)
        const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
        chunks.reduce((offset, chunk) => {
          bytes.set(chunk, offset)
          return offset + chunk.length
        }, 0)
        return bytes.buffer
      },
      async toolDetail(id) {
        const reply = await api.tool(id, { session: name })
        if (!reply.ok) throw new Error(reply.error)
        return reply.data
      },
      sendQueued: (id) => run(outbox.sendQueued(name, id)),
      dequeue: (id) => run(outbox.removeQueued(name, id)),
      editQueued: (item) => run(outbox.editQueued(name, item.id)),
      sendAgain: (item) => run(outbox.sendAgain(name, item.id)),
      discard: (item) => outbox.discard(name, item.id),
      renderAsk: (data) => <Ask data={data} asks={askActions} actions={actions} />,
    }
    return rowRenderers(actions)
  }, [name, ports, server, chat, api, outbox, asks, copy])

  return (
    <KeyboardInset edge>
      <View layout={{ flex: 1 }}>
        <View layout={{ position: 'absolute', top: 0, right: 0, bottom: -safe.bottom, left: 0, paddingLeft: safe.left, paddingRight: safe.right }}>
          <ChatList
            rows={rows}
            renderers={renderers}
            onNearTop={() => void chat.older()}
            following={following}
            onFollowingChange={setFollowing}
            topInset={safe.top + TOP_INSET}
          />
          <BottomFade height={120} />
        </View>
        <Middle show={middle} error={state.error} onRetry={connection.retry} />
        <UnderItems
          banner={banner}
          chip={chip}
          error={state.error}
          onRetry={connection.retry}
          onBrowser={state.link === 'unpaired' || server.url === DEMO_SERVER.url ? undefined : () => openLink(dashboardUrl(server, name))}
          onOlder={() => void chat.older()}
        />
        <TopItems screen="chat">
          <IconButton icon="back" label="Back" onPress={onBack} />
          <TitleCapsule
            title={title}
            project={projects.find((one) => one.id === session?.project)}
            link={state.link}
            savedAt={state.savedAt}
            removed={removed}
            onPress={onLeaveDemo || removed ? undefined : () => {
              Keyboard.dismiss()
              onMenu()
            }}
          />
          {right === 'demo' && onLeaveDemo && <DemoMark short onLeave={onLeaveDemo} />}
          {right === 'next' && (
            <NextCapsule
              count={next.count}
              onPress={() => {
                BDChrome.haptic('light')
                if (next.name !== null) onNext(next.name)
              }}
            />
          )}
        </TopItems>
        {toEnd && <ToEnd working={state.working} onPress={() => setFollowing(true)} />}
        <View layout={{ position: 'absolute', right: 0, bottom: 0, left: 0 }}>
          {removed ? <Removed draft={outbox.draft(name)} copy={copy} onBack={onBack} /> : (
            <Composer
              key={name}
              session={name}
              chat={chat}
              outbox={outbox}
              attachments={attachments}
              dictation={dictation}
              media={media}
              working={state.working}
              demo={!!onLeaveDemo}
              problem={notice}
              onSend={() => {
                setNotice(null)
                setFollowing(true)
              }}
            />
          )}
        </View>
      </View>
    </KeyboardInset>
  )
}
