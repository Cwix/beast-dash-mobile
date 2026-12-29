import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/ShowPage'

@iOS({ language: 'swift', implementation: { className: 'HybridShowPage' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridShowPage' } })
export declare class ShowPage extends View {
  public constructor()
  html: string
  onHeight: ((height: number) => void) | undefined
  onGone: (() => void) | undefined
}
