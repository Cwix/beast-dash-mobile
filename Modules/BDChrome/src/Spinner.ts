import { processColor, registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { Spinner as NativeSpinner } from './Spinner.nitro'

export interface SpinnerProps extends Omit<SharedViewProps, 'children'> {
  color: string
  size: number
  lineWidth: number
  animating: boolean
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    Spinner: { view: NativeSpinner; props: SpinnerProps }
  }
}

export const Spinner = registerView('Spinner', () => new NativeSpinner(), {
  ...viewPropsSetters,
  color: (view, color) => { view.color = processColor(color) },
  size: (view, size) => { view.size = size },
  lineWidth: (view, lineWidth) => { view.lineWidth = lineWidth },
  animating: (view, animating) => { view.animating = animating },
})
