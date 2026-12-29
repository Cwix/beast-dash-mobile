import { Android, iOS, type HybridObject } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { CopiedFile } from './CopiedFile'
import type { HapticKind } from './HapticKind'

export * from '#nitro/BDChrome'

@iOS({ language: 'swift', implementation: { className: 'HybridBDChrome' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBDChrome' } })
export declare class BDChrome extends HybridObject {
  static haptic(kind: HapticKind): void
  static osVersion(): number
  static reduceMotion(): boolean
  static reduceTransparency(): boolean
  static fontScale(): number
  static caretToEnd(): void
  static finishComposing(input: View): void
  static setMasked(input: View, masked: boolean): void
  static copiedFiles(): Promise<CopiedFile[]>
  static acceptPaste(input: View, onFiles: (files: CopiedFile[]) => void): void
}
