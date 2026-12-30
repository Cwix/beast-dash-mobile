import { createRef, useLayoutEffect, useState, type ReactNode } from 'react'
import { Platform } from 'nitro-ui-core'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Keyboard, useKeyboardInset, useSafeAreaInsets, View, type ListRenderers, type TextInputRef, type ViewRef } from 'nitro-ui-renderer'
import { createAttachments } from '../../src/core/attachments'
import type { Ports, Row, RowData } from '../../src/core/contract'
import { createDictation, type Recorder } from '../../src/core/dictation'
import { createOutbox } from '../../src/core/outbox'
import type { Pickers } from '../../src/ui/Attachments'
import { mainHeight } from '../../src/ui/chatChrome'
import { ChatList } from '../../src/ui/ChatList'
import { Composer } from '../../src/ui/Composer'
import { KeyboardInset } from '../../src/ui/KeyboardInset'
import { TOP_INSET } from '../../src/ui/kit'
import { End } from '../../src/ui/rows/End'

const KEYBOARD_TIMEOUT = 10000
const TIMEOUT = 60000
const LINES = 8

const saved = new Map<string, string>()
const ports: Pick<Ports, 'http' | 'now' | 'after' | 'newId' | 'kv' | 'phase'> = {
  http: () => Promise.reject(new Error('offline')),
  now: () => Date.now(),
  after(ms, run) {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
  newId: () => 'one',
  kv: {
    get: (key) => saved.get(key) ?? null,
    set: (key, value) => {
      saved.set(key, value)
    },
    remove: (key) => {
      saved.delete(key)
    },
  },
  phase: { current: () => 'active', onChange: () => () => {} },
}

const media: Recorder & Pickers = {
  pickPhotos: async () => [],
  takePhoto: async () => [],
  pickFiles: async () => [],
  keepCopied: async () => Promise.reject(new Error('Nothing copied')),
  upload: async () => ({ status: 200, body: '{}' }),
  cancelUpload: () => {},
  discard: () => {},
  requestMicrophone: async () => false,
  startRecording: async () => {},
  stopRecording: async () => undefined,
  level: () => 0,
  fileSize: () => 0,
}

let inset = 0
let insets: number[] = []

function Probe() {
  const value = useKeyboardInset()
  useLayoutEffect(() => {
    inset = value
    insets.push(value)
  }, [value])
  return null
}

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

const composerOf = (session: string) => {
  const outbox = createOutbox({ ports, write: async () => ({ kind: 'unconfirmed', error: 'offline' }), link: () => 'offline' })
  const attachments = createAttachments(session, { media, server: () => null, newId: ports.newId })
  const dictation = createDictation(session, { media, ports, server: () => null, deliver: () => {}, read: () => '', write: () => {} })
  const input = createRef<TextInputRef>()
  const composer = (
    <Composer
      session={session}
      chat={{ send: (text, mode) => outbox.send(session, text, mode), stop: async () => {} }}
      outbox={outbox}
      attachments={attachments}
      dictation={dictation}
      media={media}
      working={false}
      inputRef={input}
    />
  )
  return { outbox, input, composer }
}

const mount = async (session: string) => {
  const { outbox, input, composer } = composerOf(session)
  outbox.setDraft(session, 'saved draft')
  await render(
    <KeyboardInset>
      <Probe />
      {composer}
    </KeyboardInset>,
  )
  await waitFor(() => expect(input.current).not.toBe(null))
  return { outbox, input: input.current! }
}

const paras = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index): Row => ({ key: `${prefix}${index}`, kind: 'para', hash: '1', data: { kind: 'para', runs: [{ text: prefix }] } }))

const end: Row = { key: 'end', kind: 'end', hash: '1', data: { working: false, since: null, background: null, tasks: [], toolRunning: false } }

const renderers = {
  para: ({ item }) => <View key={item.key} ref={hold(item.key)} layout={{ height: 60 }} />,
  end: ({ item }) => <View ref={hold('end')}><End data={item.data} actions={{ stopTask: () => {} }} /></View>,
} as Partial<ListRenderers<RowData>> as ListRenderers<RowData>

const screen = { rows: [] as Row[], following: true, top: 0, bottom: 0, asked: 0, update: () => {} }

function Screen({ composer }: { composer: ReactNode }) {
  const safe = useSafeAreaInsets()
  const [, setVersion] = useState(0)
  screen.top = safe.top + TOP_INSET
  screen.bottom = safe.bottom
  screen.update = () => setVersion((version) => version + 1)
  return (
    <KeyboardInset>
      <Probe />
      <View layout={{ flex: 1 }}>
        <View ref={hold('list')} layout={{ position: 'absolute', top: 0, right: 0, bottom: -safe.bottom, left: 0 }}>
          <ChatList
            rows={screen.rows}
            renderers={renderers}
            onNearTop={() => { screen.asked += 1 }}
            following={screen.following}
            onFollowingChange={(following) => {
              screen.following = following
              screen.update()
            }}
            topInset={screen.top}
          />
        </View>
        <View ref={hold('composer')} layout={{ position: 'absolute', right: 0, bottom: 0, left: 0 }}>{composer}</View>
      </View>
    </KeyboardInset>
  )
}

const frame = () => new Promise<number>((resolve) => { requestAnimationFrame(resolve) })
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })
const frameOf = (key: string) => views.get(key)!.getFrameInWindow()

function bottomOf(key: string) {
  const { y, height } = frameOf(key)
  return y + height
}

const endOff = () => bottomOf('end') - bottomOf('list')
const gapOver = (key: string) => frameOf('composer').y - bottomOf(key)

const openScreen = async (session: string, rows: Row[], following = true) => {
  const { outbox, input, composer } = composerOf(session)
  outbox.setDraft(session, 'one line')
  Object.assign(screen, { rows, following, asked: 0 })
  await render(<Screen composer={composer} />)
  await waitFor(() => expect(input.current).not.toBe(null))
  await wait(500)
  return { outbox, input: input.current! }
}

describe('keyboard', () => {
  it('moves the text box above the keyboard and back', async () => {
    const { input } = await mount('harness-keyboard')
    input.focus()
    await waitFor(() => expect(inset).toBeGreaterThan(0), { timeout: KEYBOARD_TIMEOUT })
    Keyboard.dismiss()
    await waitFor(() => expect(inset).toBe(0), { timeout: KEYBOARD_TIMEOUT })
  }, TIMEOUT)

  it('follows the keyboard in one direction', async () => {
    const { input } = await mount('harness-direction')
    insets = []
    input.focus()
    await waitFor(() => expect(inset).toBeGreaterThan(0), { timeout: KEYBOARD_TIMEOUT })
    await wait(800)
    expect(insets).toEqual([...insets].sort((a, b) => a - b))
    insets = []
    Keyboard.dismiss()
    await waitFor(() => expect(inset).toBe(0), { timeout: KEYBOARD_TIMEOUT })
    await wait(800)
    expect(insets).toEqual([...insets].sort((a, b) => b - a))
  }, TIMEOUT)

  it('opens with the saved draft and takes back text the outbox returns', async () => {
    const { outbox, input } = await mount('harness-draft')
    expect(input.text).toBe('saved draft')
    outbox.setDraft('harness-draft', 'returned\nsaved draft')
    await waitFor(() => expect(input.text).toBe('returned\nsaved draft'))
  })
})

describe('the chat under a floating composer', () => {
  it('starts a short chat under the items', async () => {
    await openScreen('harness-short', [...paras('p', 2), end])
    expect(frameOf('p0').y - frameOf('list').y).toBeCloseTo(screen.top, 0)
  }, TIMEOUT)

  it('keeps the end in place while the composer grows and shrinks', async () => {
    const { outbox } = await openScreen('harness-grow', [...paras('p', 80), end])
    const before = mainHeight.get()
    const off: number[] = []
    for (const lines of [...Array(LINES).keys(), ...[...Array(LINES).keys()].reverse()]) {
      outbox.setDraft('harness-grow', Array(lines + 1).fill('line').join('\n'))
      for (let count = 0; count < 4; count++) {
        await frame()
        if (count > 0 || Platform.OS === 'ios') off.push(Math.abs(endOff()))
      }
      if (lines === LINES - 1) expect(mainHeight.get()).toBeGreaterThan(before)
    }
    expect(Math.max(...off)).toBeLessThanOrEqual(1)
    await wait(300)
    expect(mainHeight.get()).toBe(before)
    expect(gapOver('p79')).toBeCloseTo(16, 0)
    expect(screen.following).toBe(true)
  }, TIMEOUT)

  it('keeps the same gap over the composer with the keyboard open', async () => {
    const { input } = await openScreen('harness-gap', [...paras('p', 80), end])
    expect(gapOver('p79')).toBeCloseTo(16, 0)
    const closed = bottomOf('composer')
    input.focus()
    await waitFor(() => expect(inset).toBeGreaterThan(0), { timeout: KEYBOARD_TIMEOUT })
    await wait(800)
    expect(closed - bottomOf('composer')).toBeCloseTo(inset, 0)
    expect(gapOver('p79')).toBeCloseTo(16, 0)
    Keyboard.dismiss()
    await waitFor(() => expect(inset).toBe(0), { timeout: KEYBOARD_TIMEOUT })
    await wait(500)
    expect(gapOver('p79')).toBeCloseTo(16, 0)
  }, TIMEOUT)

  it('jumps to the latest row from higher up', async () => {
    await openScreen('harness-end', [...paras('p', 80), end], false)
    screen.rows = [...paras('p', 80), ...paras('n', 40), end]
    screen.update()
    await wait(500)
    expect(screen.following).toBe(false)
    expect(frameOf('p0').y - frameOf('list').y).toBeCloseTo(screen.top, 0)
    screen.following = true
    screen.update()
    await wait(500)
    expect(endOff()).toBeCloseTo(0, 0)
    expect(gapOver('n39')).toBeCloseTo(16, 0)
  }, TIMEOUT)

  it('keeps the text in place when older rows arrive under a top inset', async () => {
    await openScreen('harness-older', [...paras('p', 80), end])
    screen.following = false
    screen.update()
    await wait(300)
    const before = frameOf('p75').y
    screen.rows = [...paras('o', 40), ...screen.rows]
    screen.update()
    await wait(500)
    expect(Math.abs(frameOf('p75').y - before)).toBeLessThanOrEqual(1)
  }, TIMEOUT)
})
