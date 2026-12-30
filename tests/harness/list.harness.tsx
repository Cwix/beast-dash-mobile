import { useEffect, useState } from 'react'
import { RichText } from 'app-bdtext'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Keyboard, TextInput, useKeyboardInset, useSafeAreaInsets, View, type ListRenderers, type TextInputRef, type ViewDefinitionMap } from 'nitro-ui-renderer'
import type { Row, RowData } from '../../src/core/contract'
import { ChatList } from '../../src/ui/ChatList'
import { KeyboardInset } from '../../src/ui/KeyboardInset'
import { textRun } from '../../src/ui/rows/linkIcons'

type ViewRef = ViewDefinitionMap['View']['view']

const TIMEOUT = 60_000
const KEYBOARD_TIMEOUT = 10_000
const KEYBOARD_HEIGHT = 336
const KEYBOARD_FRAMES = 20
const LINE = 'the end stays above the keyboard while the list gets shorter and taller again. '

const paras = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index): Row => ({
    key: `${prefix}${index}`,
    kind: 'para',
    hash: '1',
    data: { kind: 'para', runs: [{ text: LINE.repeat(1 + (index % 4)) }] },
  }))

const card: Row = { key: 'card', kind: 'divider', hash: '1', data: { kind: 'divider' } }
const end: Row = { key: 'end', kind: 'end', hash: '1', data: { working: false, since: null, background: null, tasks: [], toolRunning: false } }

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

const inputs: { card: TextInputRef | null; composer: TextInputRef | null } = { card: null, composer: null }

const renderers = {
  para: ({ item }) => (
    <View key={item.key} ref={hold(item.key)} layout={{ paddingHorizontal: 16, paddingVertical: 4 }}>
      <RichText runs={item.data.runs.map(textRun)} size={15} lineHeight={23} />
    </View>
  ),
  divider: () => (
    <View layout={{ paddingHorizontal: 16 }}>
      <View layout={{ height: 200 }} />
      <TextInput ref={(input) => { inputs.card = input }} multiline layout={{ height: 64 }} />
      <View layout={{ height: 44 }} />
    </View>
  ),
  end: () => <View ref={hold('end')} layout={{ height: 24 }} />,
} as Partial<ListRenderers<RowData>> as ListRenderers<RowData>

const chat = { rows: [] as Row[], following: true, inset: 0, keyboard: 0, update: () => {} }

function Chat() {
  const [, setVersion] = useState(0)
  chat.keyboard = useKeyboardInset()
  const safe = useSafeAreaInsets()
  chat.update = () => setVersion((version) => version + 1)
  useEffect(() => () => { Keyboard.dismiss() }, [])
  return (
    <KeyboardInset>
      <View ref={hold('list')} layout={{ flex: 1, marginTop: safe.top }}>
        <ChatList
          rows={chat.rows}
          renderers={renderers}
          following={chat.following}
          onFollowingChange={(following) => {
            chat.following = following
            chat.update()
          }}
          onNearTop={() => {}}
        />
      </View>
      <TextInput ref={(input) => { inputs.composer = input }} layout={{ height: 44 }} />
      <View layout={{ height: chat.inset }} />
    </KeyboardInset>
  )
}

const frame = () => new Promise<number>((resolve) => { requestAnimationFrame(resolve) })
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })

function bottomOf(key: string) {
  const view = views.get(key)?.getFrameInWindow()
  return view === undefined || view.y === 0 ? Number.NaN : view.y + view.height
}

const belowList = (key: string) => bottomOf(key) - bottomOf('list')

function middleRow() {
  const { y, height } = views.get('list')!.getFrameInWindow()
  const middle = y + height / 4
  const found = [...views].find(([key, view]) => {
    const row = view.getFrameInWindow()
    return key.startsWith('p') && row.y <= middle && row.y + row.height > middle
  })
  return found![0]
}

async function open(following: boolean) {
  Object.assign(chat, { rows: [...paras('p', 200), card, ...(following ? [end] : [])], following: true, inset: 0 })
  await render(<Chat />)
  await wait(500)
  if (following) return
  chat.following = false
  chat.update()
  await wait(300)
  chat.rows = [...paras('p', 200), card, ...paras('n', 20), end]
  chat.update()
  await wait(500)
  expect(chat.following).toBe(false)
}

async function largest(distance: () => number, change: (count: number) => void) {
  let found = 0
  let missing = 0
  for (let count = 1; count <= KEYBOARD_FRAMES + 10; count++) {
    if (count <= KEYBOARD_FRAMES) change(count)
    await frame()
    await frame()
    const now = Math.abs(distance())
    missing = Number.isNaN(now) ? missing + 1 : 0
    if (missing > 1) return Infinity
    if (missing === 0) found = Math.max(found, now)
  }
  return found
}

function setInset(inset: number) {
  chat.inset = inset
  chat.update()
}

const shrink = (count: number) => setInset((KEYBOARD_HEIGHT * count) / KEYBOARD_FRAMES)
const grow = (count: number) => setInset(KEYBOARD_HEIGHT - (KEYBOARD_HEIGHT * count) / KEYBOARD_FRAMES)

async function openKeyboard(input: TextInputRef) {
  input.focus()
  await waitFor(() => expect(chat.keyboard).toBeGreaterThan(0), { timeout: KEYBOARD_TIMEOUT })
  await wait(800)
}

async function closeKeyboard() {
  Keyboard.dismiss()
  await waitFor(() => expect(chat.keyboard).toBe(0), { timeout: KEYBOARD_TIMEOUT })
  await wait(500)
}

describe('the list with a keyboard', () => {
  it('keeps the end in sight while it gets shorter and taller', async () => {
    await open(true)
    expect(await largest(() => belowList('end'), shrink)).toBeLessThanOrEqual(1)
    expect(belowList('end')).toBeCloseTo(0, 0)
    expect(await largest(() => belowList('end'), grow)).toBeLessThanOrEqual(1)
    expect(belowList('end')).toBeCloseTo(0, 0)
    expect(chat.following).toBe(true)
  }, TIMEOUT)

  it('leaves the text alone higher up', async () => {
    await open(false)
    const row = middleRow()
    const start = bottomOf(row)
    expect(await largest(() => bottomOf(row) - start, shrink)).toBeLessThanOrEqual(1)
    expect(await largest(() => bottomOf(row) - start, grow)).toBeLessThanOrEqual(1)
  }, TIMEOUT)

  for (const name of ['composer', 'card'] as const) {
    it(`keeps the end above the keyboard of the ${name}`, async () => {
      await open(true)
      await openKeyboard(inputs[name]!)
      expect(belowList('end')).toBeCloseTo(0, 0)
      await closeKeyboard()
      expect(belowList('end')).toBeCloseTo(0, 0)
      expect(chat.following).toBe(true)
    }, TIMEOUT)
  }

  it('closes with the keyboard still open', async () => {
    await open(true)
    chat.rows = [...paras('p', 3000), card, end]
    chat.update()
    await wait(500)
    await openKeyboard(inputs.composer!)
    await render(<View />)
    await wait(1000)
  }, TIMEOUT)
})
