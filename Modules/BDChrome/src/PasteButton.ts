import { processColor, registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { PasteButton as NativePasteButton } from './PasteButton.nitro'

export interface PasteButtonProps extends Omit<SharedViewProps, 'children'> {
  title: string
  fill: string
  ink: string
  disabled?: boolean
  onPaste: (text: string) => void
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    PasteButton: { view: NativePasteButton; props: PasteButtonProps }
  }
}

export const PasteButton = registerView('PasteButton', () => new NativePasteButton(), {
  ...viewPropsSetters,
  title: (view, title) => { view.title = title },
  fill: (view, fill) => { view.fill = processColor(fill) },
  ink: (view, ink) => { view.ink = processColor(ink) },
  disabled: (view, disabled) => { view.disabled = disabled ?? false },
  onPaste: (view, onPaste) => { view.onPaste = onPaste },
})
