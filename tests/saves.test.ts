import { describe, expect, test } from 'bun:test'
import { createSaves } from '../src/core/saves'

const PATH = '/home/demo/Downloads/a.zip'
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

function device() {
  const calls: { path: string; onProgress: (part: number) => void; done: (kept: boolean) => void; fail: () => void }[] = []
  const timers: (() => void)[] = []
  const saves = createSaves({
    save: (path, onProgress) => new Promise((done, reject) => calls.push({ path, onProgress, done, fail: () => reject(new Error('down')) })),
    after: (_, fn) => {
      timers.push(fn)
      return () => {}
    },
  })
  return { saves, calls, timers }
}

describe('saving a file to the phone', () => {
  test('counts up, says saved for a moment and then rests', async () => {
    const { saves, calls, timers } = device()
    let changes = 0
    saves.subscribe(() => changes++)
    void saves.start(PATH)
    expect(saves.of(PATH)).toEqual({ state: 'saving', pct: 0 })
    calls[0]!.onProgress(0.42)
    calls[0]!.onProgress(0.424)
    expect(saves.of(PATH)).toEqual({ state: 'saving', pct: 42 })
    expect(changes).toBe(2)
    calls[0]!.done(true)
    await settle()
    expect(saves.of(PATH)).toEqual({ state: 'saved' })
    timers[0]!()
    expect(saves.of(PATH)).toBeUndefined()
  })

  test('does not start the same file twice, and keeps two files apart', () => {
    const { saves, calls } = device()
    void saves.start(PATH)
    void saves.start(PATH)
    void saves.start('/home/demo/Downloads/b.zip')
    expect(calls.map(({ path }) => path)).toEqual([PATH, '/home/demo/Downloads/b.zip'])
  })

  test('claims nothing when the share sheet decides where the file goes', async () => {
    const { saves, calls } = device()
    void saves.start(PATH)
    calls[0]!.done(false)
    await settle()
    expect(saves.of(PATH)).toBeUndefined()
  })

  test('stays failed until it is tried again, whatever a late progress says', async () => {
    const { saves, calls } = device()
    void saves.start(PATH)
    calls[0]!.fail()
    await settle()
    calls[0]!.onProgress(0.9)
    expect(saves.of(PATH)).toEqual({ state: 'failed' })
    void saves.start(PATH)
    calls[0]!.onProgress(0.9)
    expect(saves.of(PATH)).toEqual({ state: 'saving', pct: 0 })
  })
})
