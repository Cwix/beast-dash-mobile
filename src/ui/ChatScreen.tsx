import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Keyboard, View } from 'nitro-ui-renderer'
import type { Api } from '../core/api'
import type { Asks } from '../core/ask'
import type { Attachments } from '../core/attachments'
import type { Chat, Connection, Ports, Server } from '../core/contract'
import type { Dictation } from '../core/dictation'
import { dashboardUrl } from '../core/newchat'
import type { Outbox, WriteResult } from '../core/outbox'
import { rowsOf } from '../core/rows'
import type { Pickers } from './Attachments'
import { ChatList } from './ChatList'
import { chatName, DemoBar, LinkLine } from './Chats'
import { Composer } from './Composer'
import { KeyboardInset } from './KeyboardInset'
import { rowRenderers, type RowActions } from './rows'
import { openLink } from './rows/actions'
import { Ask, type AskActions } from './rows/Ask'
import { Button, Label } from './rows/parts'
import { color, space } from './theme'

export function ChatScreen({ name, ports, server, connection, chat, api, outbox, asks, attachments, dictation, media, copy, onTitle, onMenu, onLeaveDemo }: {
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
  onMenu: () => void
  onLeaveDemo?: () => void
}) {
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
  const rows = useSyncExternalStore(feed.subscribe, feed.rows)

  useEffect(() => {
    chat.open()
    return () => {
      chat.close()
      Keyboard.dismiss()
    }
  }, [chat])

  const session = sessions.find((s) => s.name === name)
  const title = session ? chatName(session, dash?.projects ?? []).title : 'Chat'

  useEffect(() => onTitle(title), [title])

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
    <KeyboardInset>
      {onLeaveDemo && <DemoBar onLeave={onLeaveDemo} />}
      <LinkLine link={state.link} savedAt={state.savedAt} server={server} session={name} onRetry={connection.retry}>
        {!onLeaveDemo && (
          <Button
            title="Menu"
            onTap={() => {
              Keyboard.dismiss()
              onMenu()
            }}
          />
        )}
      </LinkLine>
      {state.error !== null && (
        <View layout={{ paddingHorizontal: space.lg }}>
          <Label tint={color.red}>{state.error}</Label>
        </View>
      )}
      <View layout={{ flex: 1 }}>
        {state.loaded || rows.length ? (
          <ChatList rows={rows} renderers={renderers} onNearTop={() => void chat.older()} following={following} onFollowingChange={setFollowing} />
        ) : (
          <View layout={{ padding: space.lg }}>
            <Label>Loading…</Label>
          </View>
        )}
      </View>
      {notice !== null && (
        <View layout={{ paddingHorizontal: space.lg }}>
          <Label tint={color.red}>{notice}</Label>
        </View>
      )}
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
        onSend={() => {
          setNotice(null)
          setFollowing(true)
        }}
      />
    </KeyboardInset>
  )
}
