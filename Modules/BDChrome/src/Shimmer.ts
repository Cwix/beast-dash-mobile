import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { Shimmer as NativeShimmer } from './Shimmer.nitro'

export interface ShimmerProps extends SharedViewProps {
  active: boolean
  pulse?: boolean
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    Shimmer: { view: NativeShimmer; props: ShimmerProps }
  }
}

export const Shimmer = registerView('Shimmer', () => new NativeShimmer(), {
  ...viewPropsSetters,
  active: (view, active) => { view.active = active },
  pulse: (view, pulse) => { view.pulse = pulse ?? false },
})
