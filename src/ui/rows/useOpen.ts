import { useState } from 'react'

const opened = new Set<string>()

export function useOpen(id: string): [boolean, () => void] {
  const [open, setOpen] = useState(() => opened.has(id))
  const toggle = () => {
    if (!opened.delete(id)) opened.add(id)
    setOpen(opened.has(id))
  }
  return [open, toggle]
}

const listeners = new Set<(id: string) => void>()
let version = 0

export const folds = {
  has: (id: string): boolean => opened.has(id),
  toggle(id: string) {
    if (!opened.delete(id)) opened.add(id)
    version++
    for (const listener of [...listeners]) listener(id)
  },
  version: (): number => version,
  subscribe(fn: (id: string) => void): () => void {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  },
}
