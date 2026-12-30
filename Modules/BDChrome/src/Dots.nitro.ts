import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
export * from '#nitro/Dots'

@iOS({ language: 'swift', implementation: { className: 'HybridDots' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridDots' } })
export declare class Dots extends View {
  public constructor()
  color: number
  square: boolean
  active: boolean
}
