import { useEffect, useRef } from 'react'
import { createNavigationContainerRef } from '@react-navigation/core'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import type { Ports, Server } from '../../src/core/contract'
import { createPush, type NativePush, type PushStatus } from '../../src/core/push'
import type { PushScreen } from '../../src/platform/push'
import { App, type Device, type Routes } from '../../src/ui/App'
import { ChatScreen } from '../../src/ui/ChatScreen'
import { createScreen, Tree } from './screen'

const server: Server = { url: 'http://127.0.0.1:9', token: 'harness', deviceId: 'harness', name: 'fixtures' }
const off: PushStatus = { state: 'off', message: '' }

const phoneWith = (waiting?: string) => {
  const stored = new Map<string, string>()
  const ports: Ports = {
    http: () => new Promise(() => {}),
    now: () => Date.now(),
    after(ms, run) {
      const timer = setTimeout(run, ms)
      return () => clearTimeout(timer)
    },
    newId: () => 'one',
    kv: {
      get: (key) => stored.get(key) ?? null,
      set: (key, value) => {
        stored.set(key, value)
      },
      remove: (key) => {
        stored.delete(key)
      },
    },
    secrets: { read: async () => server, write: async () => {} },
    phase: { current: () => 'active', onChange: () => () => {} },
  }
  const payload = (session: string) => JSON.stringify({ title: 'Claude', body: 'Done', session })
  let opened = waiting && payload(waiting)
  let listener = () => {}
  const native: NativePush = {
    register: async () => off,
    unregister: async () => off,
    takeOpened: () => {
      const taken = opened
      opened = undefined
      return taken
    },
    onOpened(fn) {
      listener = fn
      return () => {}
    },
    setActiveChat: () => {},
    clear: () => {},
  }
  let open: (session: string | null) => void = () => {}
  const push = createPush({ native, kv: ports.kv, phase: ports.phase, now: ports.now, open: (session) => open(session) })
  const usePush = ({ ready, supported, chat, open: openChat }: PushScreen) => {
    const latest = useRef(openChat)
    latest.current = openChat
    useEffect(() => {
      open = (session) => latest.current(session)
      return push.start()
    }, [])
    useEffect(() => push.setReady(ready, supported), [ready, supported])
    useEffect(() => push.showChat(chat), [chat])
  }
  const device: Device = {
    ports,
    media: {
      pickPhotos: async () => [],
      takePhoto: async () => [],
      pickFiles: async () => [],
      keepCopied: async () => Promise.reject(new Error('Nothing copied')),
      upload: async () => ({ status: 200, body: '{}' }),
      cancelUpload: () => {},
      discard: () => {},
      requestMicrophone: async () => false,
      startRecording: async () => {},
      stopRecording: async () => undefined,
      level: () => 0,
      fileSize: () => 0,
    },
    copy: () => {},
    report: async () => {},
    push,
    usePush,
  }
  return {
    device,
    tapPush(session: string) {
      opened = payload(session)
      listener()
    },
  }
}

const start = async ({ waiting, early }: { waiting?: string; early?: string } = {}) => {
  const phone = phoneWith(waiting)
  const screen = createScreen()
  const navigation = createNavigationContainerRef<Routes>()
  await render(<Tree ref={screen.ref}><App device={phone.device} navigation={navigation} useLinks={() => {}} /></Tree>)
  while (!navigation.isReady()) await new Promise(resolve => setTimeout(resolve, 0))
  if (early) phone.tapPush(early)
  const chats = () => screen.props(ChatScreen).map((props) => props.name)
  const shows = (name: string) =>
    waitFor(() => {
      expect(navigation.getCurrentRoute()).toMatchObject({ name: 'Chat', params: { name } })
      expect(chats()).toEqual([name])
    }, { timeout: 3000 })
  const backToList = async () => {
    navigation.goBack()
    await waitFor(() => {
      expect(navigation.getCurrentRoute()?.name).toBe('Chats')
      expect(chats()).toEqual([])
    }, { timeout: 3000 })
    expect(navigation.canGoBack()).toBe(false)
  }
  return { ...phone, navigation, shows, backToList }
}

describe('a tapped push', () => {
  it('opens its chat from the list, and back lands on the list', async () => {
    const app = await start()
    expect(app.navigation.getCurrentRoute()?.name).toBe('Chats')
    app.tapPush('pushed')
    await app.shows('pushed')
    await app.backToList()
  })

  it('replaces another open chat and its menu, and back lands on the list', async () => {
    const app = await start()
    app.navigation.navigate('Chat', { name: 'other' })
    await app.shows('other')
    app.navigation.navigate('Menu', { name: 'other' })
    await waitFor(() => expect(app.navigation.getCurrentRoute()?.name).toBe('Menu'))
    app.tapPush('pushed')
    await app.shows('pushed')
    await app.backToList()
  })

  it('that was waiting when the app started opens its chat, and back lands on the list', async () => {
    const app = await start({ waiting: 'pushed' })
    await app.shows('pushed')
    await app.backToList()
  })

  it('while the list is still appearing opens its chat and keeps it open', async () => {
    const app = await start({ early: 'pushed' })
    await new Promise(resolve => setTimeout(resolve, 1000))
    await app.shows('pushed')
    await app.backToList()
  })
})
