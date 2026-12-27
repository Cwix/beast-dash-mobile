import { createNavigationContainerRef } from '@react-navigation/core'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import type { Ports } from '../../src/core/contract'
import type { PushStatus } from '../../src/core/push'
import { App, type Device, type Routes } from '../../src/ui/App'
import { createScreen, Tree } from './screen'

const off: PushStatus = { state: 'off', message: '' }
const SLOW = { timeout: 30000 }

const deviceWith = (requests: string[]): Device => {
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

const start = async () => {
  const requests: string[] = []
  const screen = createScreen()
  const navigation = createNavigationContainerRef<Routes>()
  await render(<Tree ref={screen.ref}><App device={deviceWith(requests)} navigation={navigation} useLinks={() => {}} /></Tree>)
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
  return { screen, navigation, requests, open }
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

  it('takes the permission that a chat asks for', async () => {
    const { screen, requests, open } = await start()
    await open('Add due dates to tasks', 'claude-todo-api')
    await waitFor(() => expect(screen.text()).toContain('Allow Bash?'), SLOW)
    await screen.tap('Allow', 10000)
    await waitFor(() => expect(screen.text()).toContain('all 31 tests pass'), SLOW)
    expect(screen.text()).not.toContain('Allow Bash?')
    expect(screen.text()).not.toContain('I did not run it')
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
