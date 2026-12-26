import { processColor, registerView, viewPropsSetters, type ColorValue, type SharedViewProps } from 'nitro-ui-renderer'
import { RichText as NativeRichText } from './RichText.nitro'
import type { RichTextRun } from './RichTextRun'

export interface RichTextProps extends Omit<SharedViewProps, 'children'> {
  runs: RichTextRun[]
  size?: number
  lineHeight?: number
  color?: ColorValue
  selectable?: boolean
  onLink?: (link: string) => void
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    RichText: { view: NativeRichText; props: RichTextProps }
  }
}

export const RichText = registerView('RichText', () => new NativeRichText(), {
  ...viewPropsSetters,
  runs: (view, runs) => { view.runs = runs },
  size: (view, size) => { view.size = size ?? 17 },
  lineHeight: (view, lineHeight) => { view.lineHeight = lineHeight },
  color: (view, color) => { view.color = color === undefined ? 0x000000ff : processColor(color) },
  selectable: (view, selectable) => { view.selectable = selectable ?? false },
  onLink: (view, onLink) => { view.onLink = onLink },
})
