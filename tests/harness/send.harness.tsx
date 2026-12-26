import { useSyncExternalStore } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { View } from 'nitro-ui-renderer'
import type { Turn } from '../../src/core/contract'
import { createOutbox, type Outbox, type WriteOutcome } from '../../src/core/outbox'
import type { RowActions } from '../../src/ui/rows/actions'
import { Outbox as OutboxBubble } from '../../src/ui/rows/Messages'

const S = 'claude-demo'

const actions: RowActions = {
  copy: () => {},
  loadImage: () => Promise.reject(new Error('no image')),
  toolDetail: () => Promise.reject(new Error('no detail')),
  sendQueued: () => {},
  dequeue: () => {},
  editQueued: () => {},
  sendAgain: () => {},
  discard: () => {},
  renderAsk: () => null,
}

const phone = (answer: () => Promise<WriteOutcome>) => {
  const store = new Map<string, string>()
  const sent: string[] = []
  let ids = 0
  const start = () =>
    createOutbox({
      ports: {
        now: Date.now,
        newId: () => `o${++ids}`,
        kv: {
          get: key => store.get(key) ?? null,
          set: (key, value) => void store.set(key, value),
          remove: key => void store.delete(key),
        },
      },
      write: (path) => {
        sent.push(path)
        return answer()
      },
      link: () => 'live',
    })
  return { start, sent }
}

function Rows({ box }: { box: Outbox }) {
  const picture = useSyncExternalStore(box.subscribe, () => JSON.stringify(box.items(S)))
  const items: ReturnType<Outbox['items']> = JSON.parse(picture)
  return (
    <View layout={{ flex: 1 }}>
      {items.map(item => <OutboxBubble key={item.id} id={item.id} data={{ from: 'outbox', item }} actions={actions} />)}
    </View>
  )
}

describe('sending in Hermes', () => {
  it('sends a double tap once and hands the message to the transcript', async () => {
    const p = phone(() => Promise.resolve({ kind: 'ok', reply: { ok: true, id: 'm-1' } }))
    const box = p.start()
    await render(<Rows box={box} />)
    await Promise.all([box.send(S, 'hello', 'now'), box.send(S, 'hello', 'now')])
    expect(p.sent).toEqual(['send'])
    await waitFor(() => expect(box.items(S)[0]?.state).toBe('sent'))
    const turn: Turn = { id: 't1', role: 'user', text: 'hello', ts: Date.now() }
    box.observe(S, { turns: [turn] })
    expect(box.items(S)).toEqual([])
  })

  it('shows a message as not confirmed after a restart and does not send it again', async () => {
    const p = phone(() => new Promise(() => {}))
    void p.start().send(S, 'hello', 'now')
    await waitFor(() => expect(p.sent).toEqual(['send']))
    const box = p.start()
    await render(<Rows box={box} />)
    expect(box.items(S)[0]?.state).toBe('unconfirmed')
    expect(p.sent).toEqual(['send'])
  })
})
