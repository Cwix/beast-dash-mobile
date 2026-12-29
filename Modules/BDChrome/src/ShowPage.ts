import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { ShowPage as NativeShowPage } from './ShowPage.nitro'

export interface ShowPageProps extends Omit<SharedViewProps, 'children'> {
  html: string
  onHeight?: (height: number) => void
  onGone?: () => void
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    ShowPage: { view: NativeShowPage; props: ShowPageProps }
  }
}

export const ShowPage = registerView('ShowPage', () => new NativeShowPage(), {
  ...viewPropsSetters,
  html: (view, html) => { view.html = html },
  onHeight: (view, onHeight) => { view.onHeight = onHeight },
  onGone: (view, onGone) => { view.onGone = onGone },
})
