import { processColor, registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { Accessible as NativeAccessible } from './Accessible.nitro'
import type { AccessibleRole } from './AccessibleRole'

export interface AccessibleProps extends SharedViewProps {
  label: string
  role: AccessibleRole
  disabled?: boolean
  selected?: boolean
  hidden?: boolean
  ripple?: string
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    Accessible: { view: NativeAccessible; props: AccessibleProps }
  }
}

export const Accessible = registerView('Accessible', () => new NativeAccessible(), {
  ...viewPropsSetters,
  label: (view, label) => { view.label = label },
  role: (view, role) => { view.role = role },
  disabled: (view, disabled) => { view.disabled = disabled ?? false },
  selected: (view, selected) => { view.selected = selected ?? false },
  hidden: (view, hidden) => { view.silent = hidden ?? false },
  ripple: (view, ripple) => { view.ripple = ripple === undefined ? undefined : processColor(ripple) },
})
