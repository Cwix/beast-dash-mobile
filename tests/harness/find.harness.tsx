import { useState } from 'react'
import { RichText } from 'app-bdtext'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { View, type ListRenderers, type ViewDefinitionMap } from 'nitro-ui-renderer'
import type { Row, RowData } from '../../src/core/contract'
import { search, stepFind, type Find } from '../../src/core/find'
import { ChatList } from '../../src/ui/ChatList'

type ViewRef = ViewDefinitionMap['View']['view']

const LINE = 'a line of an answer that wraps onto the next line of the phone. '

const rows: Row[] = [
  ...Array.from({ length: 300 }, (_, index): Row => {
    const text = `${LINE.repeat(1 + (index % 4))}${index === 3 || index === 150 ? 'needle' : ''}${index === 220 ? `${LINE.repeat(60)}needle` : ''}`
    return { key: `p${index}`, kind: 'para', hash: '1', data: { kind: 'para', runs: [{ text }] } }
  }),
  { key: 'end', kind: 'end', hash: '1', data: { working: false, since: null } },
]

const views = new Map<string, ViewRef>()

function hold(key: string) {
  return (view: ViewRef | null) => {
    if (view === null) return
    views.set(key, view)
    return () => {
      if (views.get(key) === view) views.delete(key)
    }
  }
}

const renderers = {
  para: ({ item }) => (
    <View key={item.key} ref={hold(item.key)} layout={{ paddingHorizontal: 16, paddingVertical: 4 }}>
      <RichText runs={item.data.runs} size={15} lineHeight={23} />
    </View>
  ),
  end: () => <View layout={{ height: 24 }} />,
} as Partial<ListRenderers<RowData>> as ListRenderers<RowData>

const chat = { find: null as Find | null, show: (_: Find) => {} }

function Chat() {
  const [find, setFind] = useState<Find | null>(null)
  const [following, setFollowing] = useState(true)
  chat.find = find
  chat.show = (next) => {
    setFollowing(false)
    setFind(next)
  }
  return (
    <View ref={hold('list')} layout={{ flex: 1 }}>
      <ChatList rows={rows} renderers={renderers} following={following} onFollowingChange={setFollowing} onNearTop={() => {}} place={find?.place} />
    </View>
  )
}

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })

function inSight(key: string, fraction: number) {
  const list = views.get('list')!.getFrameInWindow()
  const row = views.get(key)!.getFrameInWindow()
  const point = row.y + row.height * fraction
  expect(point).toBeGreaterThanOrEqual(list.y - 1)
  expect(point).toBeLessThanOrEqual(list.y + list.height + 1)
}

async function shows(find: Find, key: string, fraction: number) {
  chat.show(find)
  await wait(600)
  await waitFor(() => inSight(key, fraction), { timeout: 5000 })
}

describe('find in chat', () => {
  it('scrolls to every hit, also to one far down a row taller than the screen', async () => {
    await render(<Chat />)
    await wait(500)
    const first = search(null, rows, 'needle', false)
    expect(first.hits.map(hit => hit.key)).toEqual(['p3', 'p150', 'p220'])
    await shows(first, 'p220', first.place!.alignment)
    const second = stepFind(first, rows, -1)
    await shows(second, 'p150', 0.5)
    const third = stepFind(second, rows, -1)
    await shows(third, 'p3', 0.5)
    const wrapped = stepFind(third, rows, -1)
    await shows(wrapped, 'p220', wrapped.place!.alignment)
  }, 60_000)
})
