import { createContext, useContext, type ReactNode } from 'react'
import { processColor, View } from 'nitro-ui-renderer'
import type { RowKind, Run } from '../../core/contract'
import { markRuns, type Hit } from '../../core/find'
import { color } from './tokens'

export type Finding = { query: string; tools: boolean; hit: Hit | null }

export const FindContext = createContext<Finding | null>(null)

const RowFind = createContext<{ query: string; on: Hit | null } | null>(null)

export function Found({ rowKey, kind, children }: { rowKey: string; kind: RowKind; children: ReactNode }) {
  const find = useContext(FindContext)
  const on = find?.hit?.key === rowKey ? find.hit : null
  const searched = find !== null && kind !== 'ask' && (find.tools || (kind !== 'event' && kind !== 'tools'))
  return (
    <RowFind.Provider value={searched ? { query: find.query, on } : null}>
      {children}
      {on ? (
        <View isUserInteractionEnabled={false} style={{ background: color.foundRow }} layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
          <View style={{ background: color.amber }} layout={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 3 }} />
        </View>
      ) : null}
    </RowFind.Provider>
  )
}

export const useCurrentHit = (): Hit | null => useContext(RowFind)?.on ?? null

export function useMarks(runs: Run[], part: number | undefined) {
  const find = useContext(RowFind)
  if (!find || part === undefined) return runs
  return markRuns(runs, find.query, find.on?.part === part ? find.on.at : null).map(({ mark, ...run }) =>
    mark ? { ...run, fill: processColor(mark === 'on' ? color.foundOn : color.found) as number } : run,
  )
}
