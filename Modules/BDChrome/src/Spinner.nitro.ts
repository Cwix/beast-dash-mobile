import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/Spinner'

@iOS({ language: 'swift', implementation: { className: 'HybridSpinner' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSpinner' } })
export declare class Spinner extends View {
  public constructor()
  color: number
  size: number
  lineWidth: number
  animating: boolean
}
