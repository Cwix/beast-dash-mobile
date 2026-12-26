import { afterAll, afterEach, beforeAll, describe, expect, it, waitFor } from 'nitro-ui-harness'
import { createApi } from '../../src/core/api'
import { asksOf, createAsks } from '../../src/core/ask'
import { createChat, streamOver } from '../../src/core/chat'
import { pair } from '../../src/core/client'
import { createConnection } from '../../src/core/connection'
import type { Chat, ChatState, Connection, Server } from '../../src/core/contract'
import { createOutbox, createWrite } from '../../src/core/outbox'
import { rowsOf } from '../../src/core/rows'
import { ports } from '../../src/platform/ports'

const URL = 'http://127.0.0.1:8799'
const CODE = 'BEAST234'
const LIVE = 'claude-atlas-shop-wt-search'
const CLEARED = 'claude-chat-260106-1120'
const ANSWER_TIMEOUT = 90000

let server: Server
let connection: Connection
let chat: Chat | undefined

const open = (name: string) => {
  const write = createWrite(ports, server)
  const outbox = createOutbox({ ports, write, link: connection.link })
  const asks = createAsks({ ports, write, link: () => opened.state().link })
  const opened = createChat(name, {
    ports,
    api: createApi(ports, server),
    connection,
    stream: streamOver(ports, server),
    outbox,
    ask: {
      asks: (pending, secrets, problems) => {
        const list = asksOf(name, pending, secrets, problems)
        asks.set(name, list)
        return list
      },
      answer: ({ session, rid, decision, answers, message }) => asks.answer(session, rid, decision, answers, message),
    },
    cache: { read: () => null, write: () => {} },
  })
  chat = opened
  const frames: { state: ChatState; keys: string[]; at: number }[] = []
  opened.subscribe(() => {
    const state = opened.state()
    frames.push({ state, keys: rowsOf(state).map(row => row.key), at: ports.now() })
  })
  opened.open()
  return { chat: opened, frames }
}

beforeAll(async () => {
  const paired = await pair(ports, URL, CODE, 'Harness')
  if ('error' in paired) throw new Error(paired.message)
  server = paired
  connection = createConnection(ports)
  connection.start()
  await waitFor(() => expect(connection.link()).toBe('live'), { timeout: 5000 })
})

afterEach(() => {
  chat?.close()
  chat = undefined
})

afterAll(async () => {
  connection.stop()
  await ports.secrets.write(null)
})

describe('live answer', () => {
  it('grows, survives a dropped stream and becomes a finished turn without an empty frame', async () => {
    const { chat: opened, frames } = open(LIVE)
    await waitFor(() => expect(opened.state().live?.steps.length).toBeGreaterThan(0), { timeout: 20000 })
    const { id } = opened.state().live!
    const from = frames.length
    await fetch(`${URL}/_drop`)
    await waitFor(() => expect(opened.state().link).not.toBe('live'), { timeout: 3000 })
    expect(opened.state().working).toBe(false)
    await waitFor(() => expect(opened.state().link).toBe('live'), { timeout: 5000 })
    expect(opened.state().live?.id).toBe(id)
    await waitFor(() => expect(opened.state().live).toBeNull(), { timeout: ANSWER_TIMEOUT })
    expect(opened.state().turns.at(-1)!.role).toBe('assistant')
    for (const { keys } of frames.slice(from)) {
      expect(new Set(keys).size).toBe(keys.length)
      expect(keys.some(key => key.startsWith(`l:${id}:`))).toBe(true)
    }
  }, ANSWER_TIMEOUT + 30000)

  it('shows the divider in a chat that was just cleared', async () => {
    const { chat: opened } = open(CLEARED)
    await waitFor(() => expect(opened.state().loaded).toBe(true), { timeout: 5000 })
    expect(opened.state().turns.map(turn => turn.newConversation)).toEqual([true])
  })
})
