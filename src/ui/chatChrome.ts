import type { ChatState, Link } from '../core/contract'

let height = 58
const listeners = new Set<() => void>()

export const composerHeight = (): number => height

export function onComposerHeight(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function setComposerHeight(measured: number): void {
  const next = Math.ceil(measured)
  if (next <= 0 || next === height) return
  height = next
  for (const listener of [...listeners]) listener()
}

const blocked: Partial<Record<Link, string>> = {
  unpaired: 'Not paired',
  'app-too-old': 'Update the app',
  'server-too-old': 'Update the server',
}

export interface Chrome {
  banner: string | null
  middle: 'loading' | 'empty' | 'error' | null
  chip: 'error' | 'loading' | 'failed' | null
  right: 'demo' | 'next' | null
  toEnd: boolean
}

export function chromeOf({ state, removed = false, rows, following, demo, waiting }: {
  state: Pick<ChatState, 'link' | 'loaded' | 'error' | 'older' | 'working'>
  removed?: boolean
  rows: number
  following: boolean
  demo: boolean
  waiting: number
}): Chrome {
  const banner = blocked[state.link] ?? null
  const bare = rows <= 1
  const failed = state.error !== null
  const middle = removed || !bare || (state.loaded && state.working) ? null : state.loaded ? 'empty' : banner !== null ? null : failed ? 'error' : 'loading'
  const older = state.older === 'loading' || state.older === 'failed' ? state.older : null
  return {
    banner,
    middle,
    chip: banner !== null || removed ? null : failed && middle !== 'error' ? 'error' : older,
    right: demo ? 'demo' : state.link === 'live' && waiting > 0 ? 'next' : null,
    toEnd: !following && !bare,
  }
}

export function canSend(draft: string, attached: number): boolean {
  return draft.trim() !== '' || attached > 0
}
