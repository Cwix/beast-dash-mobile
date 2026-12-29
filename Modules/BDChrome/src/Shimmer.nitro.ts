import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/Shimmer'

@iOS({ language: 'swift', implementation: { className: 'HybridShimmer' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridShimmer' } })
export declare class Shimmer extends View {
  public constructor()
  active: boolean
  pulse: boolean
}
