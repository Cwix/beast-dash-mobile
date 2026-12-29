import type { Ports } from './contract'

export type SaveState = { state: 'saving'; pct: number } | { state: 'saved' } | { state: 'failed' }

export type Saves = ReturnType<typeof createSaves>

const SAVED_MS = 2000

export function createSaves({ save, after }: { save: (path: string, onProgress: (part: number) => void) => Promise<boolean>; after: Ports['after'] }) {
  const states = new Map<string, SaveState>()
  const listeners = new Set<() => void>()
  const put = (path: string, next: SaveState | null) => {
    if (next) states.set(path, next)
    else states.delete(path)
    for (const listener of [...listeners]) listener()
  }

  return {
    of: (path: string) => states.get(path),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async start(path: string) {
      if (states.get(path)?.state === 'saving') return
      let running = true
      put(path, { state: 'saving', pct: 0 })
      try {
        const kept = await save(path, (part) => {
          const known = states.get(path)
          const pct = Math.floor(part * 100)
          if (running && known?.state === 'saving' && known.pct !== pct) put(path, { state: 'saving', pct })
        })
        running = false
        put(path, kept ? { state: 'saved' } : null)
        if (!kept) return
        after(SAVED_MS, () => {
          if (states.get(path)?.state === 'saved') put(path, null)
        })
      } catch {
        running = false
        put(path, { state: 'failed' })
      }
    },
  }
}
