import { expect, it, render } from 'nitro-ui-harness'
import { Appearance } from 'nitro-ui-renderer'
import { App } from '../../src/ui/App'

it('starts the app in dark appearance', async () => {
  await render(<App />)
  expect(Appearance.getColorScheme()).toBe('dark')
})
