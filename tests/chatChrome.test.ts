import { describe, expect, mock, test } from 'bun:test'
import { canSend, chromeOf, composerHeight, onComposerHeight, setComposerHeight } from '../src/ui/chatChrome'

describe('the composer height', () => {
  test('tells the listeners once per change and nothing for the same height', () => {
    const heard = mock(() => {})
    const stop = onComposerHeight(heard)
    setComposerHeight(80)
    setComposerHeight(80)
    setComposerHeight(79.6)
    expect(composerHeight()).toBe(80)
    expect(heard).toHaveBeenCalledTimes(1)
    setComposerHeight(102)
    expect(composerHeight()).toBe(102)
    expect(heard).toHaveBeenCalledTimes(2)
    stop()
    setComposerHeight(58)
    expect(heard).toHaveBeenCalledTimes(2)
  })

  test('ignores a view that has no size yet', () => {
    setComposerHeight(58)
    setComposerHeight(0)
    expect(composerHeight()).toBe(58)
  })
})

type Input = Parameters<typeof chromeOf>[0]
const of = ({ state, ...more }: Partial<Omit<Input, 'state'>> & { state?: Partial<Input['state']> } = {}) =>
  chromeOf({
    state: { link: 'live', loaded: true, error: null, older: 'none', working: false, ...state },
    rows: 20, following: true, demo: false, waiting: 0, ...more,
  })

describe('what floats over the chat', () => {
  test('the right slot shows Demo before Next, and Next only when the link is live', () => {
    expect(of().right).toBe(null)
    expect(of({ waiting: 2 }).right).toBe('next')
    expect(of({ waiting: 2, demo: true }).right).toBe('demo')
    for (const link of ['connecting', 'stale', 'offline', 'unpaired'] as const) expect(of({ waiting: 2, state: { link } }).right).toBe(null)
  })

  test('the button to the end shows only after scrolling up in a chat with rows', () => {
    expect(of().toEnd).toBe(false)
    expect(of({ following: false }).toEnd).toBe(true)
    expect(of({ following: false, rows: 1 }).toEnd).toBe(false)
  })

  test('a chat without rows is loading, empty or failed', () => {
    expect(of({ rows: 1, state: { loaded: false } }).middle).toBe('loading')
    expect(of({ rows: 1 }).middle).toBe('empty')
    expect(of({ rows: 1, state: { working: true } }).middle).toBe(null)
    expect(of({ rows: 1, state: { loaded: false, error: 'HTTP 500' } })).toMatchObject({ middle: 'error', chip: null })
    expect(of({ rows: 2, state: { loaded: false } }).middle).toBe(null)
  })

  test('an error over a loaded chat stays visible', () => {
    expect(of({ state: { error: 'HTTP 500' } })).toMatchObject({ middle: null, chip: 'error' })
    expect(of({ rows: 1, state: { error: 'HTTP 500' } })).toMatchObject({ middle: 'empty', chip: 'error' })
  })

  test('older messages show while they load and when they fail', () => {
    expect(of({ state: { older: 'more' } }).chip).toBe(null)
    expect(of({ state: { older: 'loading' } }).chip).toBe('loading')
    expect(of({ state: { older: 'failed' } }).chip).toBe('failed')
  })

  test('a blocked link shows only its banner', () => {
    expect(of({ rows: 1, state: { link: 'app-too-old', loaded: false, error: 'HTTP 500', older: 'failed' } })).toMatchObject({ banner: 'Update the app', middle: null, chip: null })
    expect(of({ state: { link: 'server-too-old' } }).banner).toBe('Update the server')
    expect(of({ state: { link: 'unpaired' } }).banner).toBe('Not paired')
    for (const link of ['live', 'connecting', 'stale', 'offline'] as const) expect(of({ state: { link } }).banner).toBe(null)
  })
})

test('there is something to send with text or an attachment', () => {
  expect(canSend('', 0)).toBe(false)
  expect(canSend(' \n ', 0)).toBe(false)
  expect(canSend('hi', 0)).toBe(true)
  expect(canSend('', 1)).toBe(true)
})
