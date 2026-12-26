import { useState } from 'react'

const opened = new Set<string>()

export function useOpen(id: string): [boolean, () => void] {
  const [, setTurn] = useState(0)
  const toggle = () => {
    if (!opened.delete(id)) opened.add(id)
    setTurn(n => n + 1)
  }
  return [opened.has(id), toggle]
}
