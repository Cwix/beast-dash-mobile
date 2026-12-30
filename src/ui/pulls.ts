import { createContext, useContext, useEffect, useSyncExternalStore } from 'react'
import type { Pull } from '../core/contract'
import { NO_PULLS, type Pulls } from '../core/pulls'
import { color } from './rows/tokens'

export const PullsContext = createContext<Pulls>(NO_PULLS)

export const pullColor: Record<Pull['state'], string> = {
  open: color.green,
  draft: color.muted,
  merged: color.purple,
  closed: color.red,
}

export function usePull(key: string | undefined): Pull | undefined {
  const pulls = useContext(PullsContext)
  useEffect(() => {
    if (key) pulls.ask(key)
  }, [pulls, key])
  return useSyncExternalStore(pulls.subscribe, () => (key ? pulls.get(key) : undefined))
}

export function usePullStates(keys: string[], asked: string[]): Map<string, Pull['state']> {
  const pulls = useContext(PullsContext)
  const wanted = asked.join(' ')
  const ready = useSyncExternalStore(pulls.subscribe, () => keys.map((key) => `${key}=${pulls.get(key)?.state ?? ''}`).join(' '))
  useEffect(() => {
    for (const key of wanted.split(' ')) if (key) pulls.ask(key)
  }, [pulls, wanted])
  return new Map(ready.split(' ').flatMap((one) => {
    const [key, state] = one.split('=') as [string, Pull['state'] | undefined]
    return state ? [[key, state] as const] : []
  }))
}
