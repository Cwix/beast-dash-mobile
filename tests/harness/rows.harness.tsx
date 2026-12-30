import { createRef, type ReactNode } from 'react'
import { describe, expect, it, render } from 'nitro-ui-harness'
import { View, type ViewRef } from 'nitro-ui-renderer'
import type { Link, Run, Session } from '../../src/core/contract'
import { blocksOf } from '../../src/core/markdown'
import { chatData, ChatRow } from '../../src/ui/Chats'
import { Tag } from '../../src/ui/kit'
import type { RowActions } from '../../src/ui/rows/actions'
import { BlockView } from '../../src/ui/rows/Blocks'
import { User } from '../../src/ui/rows/Turns'
import { Rich } from '../../src/ui/rows/parts'
import { color } from '../../src/ui/theme'
import { createScreen, Tree } from './screen'

const COLUMN = 340
const SHARE = 0.84
const INDENT = 16
const MARKER = 22
const QUOTE_GAP = 12
const BAR = 2
const LONG = 'Fix the form on the page with the prices, then read the last three reports and write what changed in each of them'

const actions: RowActions = {
  copy: () => {},
  loadImage: () => Promise.reject(new Error('no image')),
  toolDetail: () => Promise.reject(new Error('no detail')),
  sendQueued: () => {},
  dequeue: () => {},
  editQueued: () => {},
  sendAgain: () => {},
  discard: () => {},
  stopTask: () => {},
  renderAsk: () => null,
}

const sizeOf = async (children: ReactNode, layout: object = {}) => {
  const ref = createRef<ViewRef>()
  const { unmount } = await render(
    <View layout={{ width: COLUMN, alignSelf: 'flex-start', alignItems: 'flex-start' }}>
      <View ref={ref} layout={layout}>{children}</View>
    </View>,
  )
  const { width, height } = ref.current!.getFrame()
  await unmount()
  return { width, height }
}

const blocks = (text: string) => blocksOf(text).map((b, i) => <BlockView key={i} id={`${i}`} block={b} actions={actions} />)
const runsOf = (text: string): Run[] => [{ text }]
const words = (text: string, layout?: object) => sizeOf(<Rich runs={runsOf(text)} />, layout)
const inMessage = (text: string) => sizeOf(blocks(text), { maxWidth: COLUMN * SHARE })
const inAnswer = (text: string) => sizeOf(blocks(text), { width: COLUMN })
const message = (text: string) => sizeOf(<User id="u" data={{ turnId: 't', text, ts: null, queued: false }} actions={actions} />, { width: COLUMN })

const items: Record<string, { text: string; before: number }> = {
  'a numbered item': { text: '1. Fix the form', before: MARKER },
  'a bullet': { text: '- Fix the form', before: MARKER },
  'a checkbox': { text: '- [ ] Fix the form', before: MARKER },
  'a quote': { text: '> Fix the form', before: BAR + QUOTE_GAP },
}

describe('a user message', () => {
  for (const [name, { text, before }] of Object.entries(items)) {
    it(`${name} is as wide as its text, on one line`, async () => {
      const plain = await words('Fix the form')
      const block = await inMessage(text)
      expect(Math.abs(block.width - before - plain.width)).toBeLessThan(4)
      expect(Math.abs(block.height - plain.height)).toBeLessThan(2)
      expect(Math.abs((await message(text)).height - (await message('Fix the form')).height)).toBeLessThan(2)
    })

    it(`${name} that is long wraps at the widest message`, async () => {
      const long = text.replace('Fix the form', LONG)
      const room = COLUMN * SHARE - before
      const block = await inMessage(long)
      expect(block.width).toBeLessThan(COLUMN * SHARE + 1)
      expect(Math.abs(block.height - (await words(LONG, { width: room })).height)).toBeLessThan(2)
    })
  }

  it('a nested item keeps its indent and one line each', async () => {
    const plain = await words('Fix the form')
    const block = await inMessage('1. One\n   - Fix the form')
    expect(Math.abs(block.width - INDENT - MARKER - plain.width)).toBeLessThan(4)
    expect(Math.abs(block.height - plain.height * 2)).toBeLessThan(2)
  })

  it('code is as wide as its longest line', async () => {
    const line = 'const total = 12'
    const block = await inMessage(`\`\`\`\n${line}\n\`\`\``)
    expect(block.width).toBeGreaterThan(line.length * 6)
  })

  it('a table is as wide as its columns', async () => {
    const block = await inMessage('| Name | Price |\n| --- | --- |\n| Tea | 12 |')
    expect(block.width).toBeGreaterThan(110)
  })

  it('a code line and a short table cell stay on one line at every text size', async () => {
    expect((await inAnswer('```\nconst total = 12 + 30 + 58\n```')).height).toBe((await inAnswer('```\na\n```')).height)
    expect((await inAnswer('| Name | Price |\n| --- | --- |\n| Peppermint | `12.50` |')).height).toBe((await inAnswer('| N | P |\n| --- | --- |\n| T | `1` |')).height)
  })

  it('a picture has room', async () => {
    const block = await message('![a.png](/tmp/a.png)')
    const room = COLUMN * SHARE - 30
    expect(Math.abs(block.height - 22 - (room * 9) / 16)).toBeLessThan(2)
  })
})

describe('an answer', () => {
  it('a picture keeps its shape in the width that is left', async () => {
    const block = await inAnswer('![a.png](/tmp/a.png)')
    expect(Math.abs(block.height - (COLUMN * 9) / 16)).toBeLessThan(2)
  })

  for (const [name, { text, before }] of Object.entries(items)) {
    it(`${name} takes the width that is left`, async () => {
      const block = await inAnswer(text.replace('Fix the form', LONG))
      expect(Math.abs(block.height - (await words(LONG, { width: COLUMN - before })).height)).toBeLessThan(2)
      expect(Math.abs((await inAnswer(text)).height - (await words('Fix the form')).height)).toBeLessThan(2)
    })
  }
})

describe('a chat row', () => {
  const states: [string, Link][] = [['idle', 'live'], ['working', 'live'], ['permission', 'live'], ['question', 'live'], ['error', 'live'], ['limit', 'live'], ['permission', 'offline']]
  const rows = states.map(([key, link], i) =>
    chatData({ name: `claude-${i}`, claude: { state: 'idle', status: { key }, lastPrompt: 'Run the tests' } } as unknown as Session, [], {
      link,
      savedAt: null,
      now: 0,
      open: () => {},
      first: i === 0,
      last: i === states.length - 1,
    }),
  )

  it('has the same flat fill in every state, and a loud one keeps its tag without a left bar', async () => {
    const screen = createScreen()
    await render(
      <Tree ref={screen.ref}>
        <View layout={{ width: COLUMN }}>
          {rows.map((row, i) => <ChatRow key={i} {...row} />)}
        </View>
      </Tree>,
    )
    const views = screen.props(View)
    expect(views.filter((props) => props.layout?.minHeight === 66).map((props) => props.style.background)).toEqual(rows.map(() => color.surface))
    expect(views.filter((props) => props.layout?.width === 3)).toHaveLength(0)
    expect(screen.props(Tag).map((props) => props.word).sort()).toEqual(['Allow', 'Answer'])
  })
})
