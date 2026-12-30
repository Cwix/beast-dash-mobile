import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { RichTextRun } from './RichTextRun'

export * from '#nitro/RichText'

@iOS({ language: 'swift', implementation: { className: 'HybridRichText' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridRichText' } })
export declare class RichText extends View {
  public constructor()
  runs: RichTextRun[]
  size: number
  lineHeight: number | undefined
  color: number
  codeColor: number | undefined
  codeSize: number | undefined
  linkColor: number | undefined
  onLink: ((link: string) => void) | undefined

  linkAt(x: number, y: number): string | undefined
}
