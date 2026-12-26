import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { AccessibleRole } from './AccessibleRole'

export * from '#nitro/Accessible'

@iOS({ language: 'swift', implementation: { className: 'HybridAccessible' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAccessible' } })
export declare class Accessible extends View {
  public constructor()
  label: string
  role: AccessibleRole
  disabled: boolean
  selected: boolean
  silent: boolean
  ripple: number | undefined
}
