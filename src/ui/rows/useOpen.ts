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
