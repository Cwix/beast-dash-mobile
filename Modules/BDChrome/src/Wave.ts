import { processColor, registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { Wave as NativeWave } from './Wave.nitro'

export interface WaveProps extends Omit<SharedViewProps, 'children'> {
  color: string
  level: number
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    Wave: { view: NativeWave; props: WaveProps }
  }
}

export const Wave = registerView('Wave', () => new NativeWave(), {
  ...viewPropsSetters,
  color: (view, color) => { view.color = processColor(color) },
  level: (view, level) => { view.level = level },
})
