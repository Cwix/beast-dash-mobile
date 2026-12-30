import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/PasteButton'

@iOS({ language: 'swift', implementation: { className: 'HybridPasteButton' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridPasteButton' } })
export declare class PasteButton extends View {
  public constructor()
  title: string
  fill: number
  ink: number
  disabled: boolean
  onPaste: ((text: string) => void) | undefined
}
