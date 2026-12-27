import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/Wave'

@iOS({ language: 'swift', implementation: { className: 'HybridWave' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridWave' } })
export declare class Wave extends View {
  public constructor()
  color: number
  level: number
}
