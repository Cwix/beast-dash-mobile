import { createNavigationContainerRef } from '@react-navigation/core'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { View } from 'nitro-ui-renderer'
import type { Ports } from '../../src/core/contract'
import type { PushStatus } from '../../src/core/push'
import type { Report } from '../../src/core/report'
import { App, type Device, type Routes } from '../../src/ui/App'
import { SwipeRow } from '../../src/ui/Swipe'
import { createScreen, Tree } from './screen'

const off: PushStatus = { state: 'off', message: '' }
const SLOW = { timeout: 30000 }
const TALL = 2400

const deviceWith = (requests: string[], reports: Report[]): Device => {
  const stored = new Map<string, string>()
  let ids = 0
  const ports: Ports = {
    http({ url }) {
      requests.push(url)
      return Promise.reject(new Error(`The demo made a request to ${url}`))
    },
    now: () => Date.now(),
    after(ms, run) {
      const timer = setTimeout(run, ms)
      return () => clearTimeout(timer)
    },
    newId: () => `id${++ids}`,
    kv: {
      get: (key) => stored.get(key) ?? null,
      set: (key, value) => {
        stored.set(key, value)
      },
      remove: (key) => {
        stored.delete(key)
      },
    },
    secrets: { read: async () => null, write: async () => {} },
    phase: { current: () => 'active', onChange: () => () => {} },
  }
  return {
    ports,
    media: {
      pickPhotos: async () => [],
      takePhoto: async () => [],
      pickFiles: async () => [],
      keepCopied: async () => Promise.reject(new Error('Nothing copied')),
      upload: async (uploadId, uri, url) => {
        requests.push(url)
        return { status: 500, body: '{}' }
      },
      cancelUpload: () => {},
      discard: () => {},
      requestMicrophone: async () => false,
      startRecording: async () => {},
      stopRecording: async () => undefined,
      level: () => 0,
      fileSize: () => 0,
    },
    copy: () => {},
    report: async (report) => {
      reports.push(report)
    },
    push: {
      start: () => () => {},
      setReady: () => {},
      showChat: () => {},
      enable: async () => off,
      disable: async () => off,
      forget: async () => off,
      restore: () => {},
      status: () => off,
      subscribe: () => () => {},
    },
    usePush: () => {},
  }
}

const start = async (height?: number) => {
  const requests: string[] = []
  const reports: Report[] = []
  const screen = createScreen()
  const navigation = createNavigationContainerRef<Routes>()
  await render(
    <Tree ref={screen.ref}>
      <View layout={height ? { position: 'absolute', left: 0, right: 0, bottom: 0, height } : { flex: 1 }}>
        <App device={deviceWith(requests, reports)} navigation={navigation} useLinks={() => {}} />
      </View>
    </Tree>,
  )
  await screen.tap('Try the demo')
  await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chats'), SLOW)
  await screen.tap('Chats')
  await waitFor(() => {
    for (const title of ['Scale recipes by servings', 'Add a weekly forecast', 'Add due dates to tasks']) expect(screen.has(title)).toBe(true)
  }, SLOW)
  const open = async (title: string, name: string) => {
    await screen.tap(title)
    await waitFor(() => expect(navigation.getCurrentRoute()).toMatchObject({ name: 'Chat', params: { name } }))
  }
  return { screen, navigation, requests, reports, open }
}

describe('the demo without a server', () => {
  it('shows the list and a chat whose live answer grows and finishes', async () => {
    const { screen, requests, open } = await start()
    await open('Add a weekly forecast', 'claude-weather-cli')
    await waitFor(() => expect(screen.text()).toContain('I will start by looking'), SLOW)
    const early = screen.text()
    expect(early).not.toContain('other scripts can read the output')
    await waitFor(() => expect(screen.text()).toContain('other scripts can read the output'), SLOW)
    await waitFor(() => expect(screen.text()).toContain('worked '), SLOW)
    expect(requests).toEqual([])
  }, 90000)

  it('ends a chat from the list after a swipe opened its row', async () => {
    const { screen, navigation, requests } = await start()
    const row = () => screen.props(SwipeRow).find((props) => props.title === 'Scale recipes by servings')
    row()!.swipe(true)
    await waitFor(() => expect(row()!.swiped).toBe(true))
    await screen.tap('Kill Scale recipes by servings')
    await waitFor(() => expect(row()).toBeUndefined(), SLOW)
    expect(screen.has('Add a weekly forecast')).toBe(true)
    expect(navigation.getCurrentRoute()?.name).toBe('Chats')
    expect(requests).toEqual([])
  }, 90000)

  it('asks once more before it kills a chat that Claude works in, and forgets it when the row closes', async () => {
    const { screen } = await start()
    const row = () => screen.props(SwipeRow).find((props) => props.title === 'Add a weekly forecast')
    row()!.swipe(true)
    await waitFor(() => expect(row()!.swiped).toBe(true))
    await screen.tap('Kill Add a weekly forecast')
    await waitFor(() => expect(screen.has('Stop it?')).toBe(true))
    expect(row()!.busy).toBe(false)
    await screen.tap('Mission Control')
    await waitFor(() => expect(row()!.swiped).toBe(false))
    await screen.tap('Chats')
    row()!.swipe(true)
    await waitFor(() => expect(row()!.swiped).toBe(true))
    await screen.tap('Kill Add a weekly forecast')
    await screen.tap('Stop it? Add a weekly forecast')
    await waitFor(() => expect(row()).toBeUndefined(), SLOW)
  }, 90000)

  it('archives a plan from the overview after a swipe, and Undo brings it back', async () => {
    const { screen, requests } = await start(TALL)
    await screen.tap('Mission Control')
    await screen.tap('Plans')
    const title = 'Reminders by email'
    const plans = () => screen.props(SwipeRow).filter((props) => props.action === 'Archive')
    const row = () => plans().find((props) => props.title === title)
    const here = () => row() !== undefined
    await waitFor(() => expect(plans()).toHaveLength(2), SLOW)
    expect(plans().find((props) => props.last)?.title).toBe(title)
    row()!.swipe(true)
    await waitFor(() => expect(row()!.swiped).toBe(true))
    await screen.tap(`Archive ${title}`)
    await waitFor(() => expect(here()).toBe(false), SLOW)
    await waitFor(() => expect(screen.text()).toContain(`Archived ${title}`))
    expect(here()).toBe(false)
    await screen.tap('Undo')
    await waitFor(() => expect(here()).toBe(true), SLOW)
    expect(plans().find((props) => props.last)?.title).toBe(title)
    expect(screen.has('Undo')).toBe(false)
    expect(requests).toEqual([])
  }, 90000)

  it('runs a plan to the end from its screen and turns it off in the chat', async () => {
    const { screen, navigation, requests, open } = await start()
    await open('Scale recipes by servings', 'claude-recipe-box')
    await screen.tap('Menu', 10000)
    await new Promise((opened) => setTimeout(opened, 1000))
    await screen.tap('Plan', 10000)
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Plan'), SLOW)
    await screen.tap('Run to the end, off', 10000)
    await waitFor(() => expect(screen.has('Run to the end, on')).toBe(true), SLOW)
    await screen.tap('Back')
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chat'), SLOW)
    await waitFor(() => expect(screen.text()).toContain('Running to the end'), SLOW)
    await screen.tap('Turn off')
    await waitFor(() => expect(screen.text()).not.toContain('Running to the end'), SLOW)
    expect(requests).toEqual([])
  }, 90000)

  it('takes the permission that a chat asks for', async () => {
    const { screen, requests, open } = await start()
    await open('Add due dates to tasks', 'claude-todo-api')
    await waitFor(() => expect(screen.text()).toContain('Claude wants to use Bash'), SLOW)
    await screen.tap('Allow', 10000)
    await waitFor(() => expect(screen.text()).toContain('all 31 tests pass'), SLOW)
    expect(screen.text()).not.toContain('Claude wants to use Bash')
    expect(screen.text()).not.toContain('I did not run it')
    expect(requests).toEqual([])
  }, 90000)

  it('reports the last answer to the developer without leaving the app', async () => {
    const { screen, navigation, requests, reports, open } = await start()
    await open('Scale recipes by servings', 'claude-recipe-box')
    await screen.tap('Menu', 10000)
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Menu'), SLOW)
    expect(screen.has('Open in browser')).toBe(false)
    await screen.tap('Report last answer', 10000)
    await screen.tap('Offensive')
    await screen.tap('Send report')
    await waitFor(() => expect(screen.text()).toContain('The report was sent'), SLOW)
    expect(reports).toHaveLength(1)
    expect(reports[0]).toMatchObject({ reason: 'Offensive', note: '' })
    expect(reports[0]!.answer.length).toBeGreaterThan(0)
    expect(requests).toEqual([])
  }, 90000)

  it('changes the model and effort of a chat, and kills it after a question', async () => {
    const { screen, navigation, requests, open } = await start()
    await open('Scale recipes by servings', 'claude-recipe-box')
    await waitFor(() => expect(screen.text()).toContain('Sonnet 5.5 · med'), SLOW)
    await screen.tap('Menu', 10000)
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Menu'), SLOW)
    await screen.tap('Model', 10000)
    await screen.tap('Opus')
    await waitFor(() => expect(screen.has('Kill session')).toBe(true), SLOW)
    await screen.tap('Effort')
    await screen.tap('high')
    await waitFor(() => expect(screen.text()).toContain('Opus 5 · high'), SLOW)
    await screen.tap('Kill session', 10000)
    await waitFor(() => expect(screen.text()).toContain('Kill this session?'), SLOW)
    await screen.tap('Cancel')
    await waitFor(() => expect(screen.has('Rename')).toBe(true), SLOW)
    await screen.tap('Kill session')
    await waitFor(() => expect(screen.text()).toContain('Kill this session?'), SLOW)
    await screen.tap('Kill session')
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chats'), SLOW)
    await waitFor(() => expect(screen.has('Scale recipes by servings')).toBe(false), SLOW)
    expect(screen.has('Add a weekly forecast')).toBe(true)
    expect(requests).toEqual([])
  }, 90000)

  it('puts an empty chat in the place of the old one for New chat here', async () => {
    const { screen, navigation, requests, open } = await start()
    await open('Scale recipes by servings', 'claude-recipe-box')
    await screen.tap('Menu', 10000)
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Menu'), SLOW)
    await new Promise((shown) => setTimeout(shown, 700))
    await screen.tap('New chat here', 10000)
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chat'), SLOW)
    expect(navigation.getRootState()?.routes.map(({ name }) => name)).toEqual(['Chats', 'Chat'])
    expect(navigation.getCurrentRoute()?.params).not.toEqual({ name: 'claude-recipe-box' })
    await waitFor(() => expect(screen.has('Scale recipes by servings')).toBe(false), SLOW)
    expect(requests).toEqual([])
  }, 90000)

  it('goes back to the connect screen with Leave demo', async () => {
    const { screen, requests } = await start()
    if (!screen.has('Leave demo')) await screen.tap('Demo')
    await screen.tap('Leave demo')
    await waitFor(() => {
      expect(screen.has('Try the demo')).toBe(true)
      expect(screen.text()).toContain('Connect to Beast Dash')
      expect(screen.has('Add due dates to tasks')).toBe(false)
    }, SLOW)
    expect(requests).toEqual([])
  }, 90000)
})
