import { Application, processColor, renderRoot, ViewController, Window } from 'nitro-ui-renderer'
import { App } from './ui/App'
import { color } from './ui/theme'

// registerApp paints the root view white, and that shows around the screens while they move.
Application.registerRoot((scene) => {
  const controller = new ViewController()
  controller.view.setBackgroundColor(processColor(color.bg))
  const unmount = renderRoot(<App />, controller, scene)
  const window = new Window(scene, controller)
  window.addOnClosedListener(unmount)
  return window
})
