import { processColor, registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { Dots as NativeDots } from './Dots.nitro'

export interface DotsProps extends Omit<SharedViewProps, 'children'> {
  color: string
  square: boolean
  active: boolean
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    Dots: { view: NativeDots; props: DotsProps }
  }
}

export const Dots = registerView('Dots', () => new NativeDots(), {
  ...viewPropsSetters,
  color: (view, color) => { view.color = processColor(color) },
  square: (view, square) => { view.square = square },
  active: (view, active) => { view.active = active },
})
