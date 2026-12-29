import { processColor, registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { Ring as NativeRing } from './Ring.nitro'

export interface RingProps extends Omit<SharedViewProps, 'children'> {
  color: string
  trackColor: string
  markColor: string
  pct: number
  mark: number | undefined
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    Ring: { view: NativeRing; props: RingProps }
  }
}

export const Ring = registerView('Ring', () => new NativeRing(), {
  ...viewPropsSetters,
  color: (view, color) => { view.color = processColor(color) },
  trackColor: (view, color) => { view.trackColor = processColor(color) },
  markColor: (view, color) => { view.markColor = processColor(color) },
  pct: (view, pct) => { view.pct = pct },
  mark: (view, mark) => { view.mark = mark },
})
