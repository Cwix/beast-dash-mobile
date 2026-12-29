import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/Ring'

@iOS({ language: 'swift', implementation: { className: 'HybridRing' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridRing' } })
export declare class Ring extends View {
  public constructor()
  color: number
  trackColor: number
  markColor: number
  pct: number
  mark: number | undefined
}
