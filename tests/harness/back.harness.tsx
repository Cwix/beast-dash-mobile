import { createNavigationContainerRef } from '@react-navigation/core'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import type { Ports, Server, Session } from '../../src/core/contract'
import type { PushStatus } from '../../src/core/push'
import { App, type Device, type Routes } from '../../src/ui/App'
import { listOrder, stateOf } from '../../src/ui/Chats'

const server: Server = { url: 'http://127.0.0.1:9', token: 'harness', deviceId: 'harness', name: 'fixtures' }
const off: PushStatus = { state: 'off', message: '' }

const deviceWith = (saved: Server | null): Device => {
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
    secrets: { read: async () => saved, write: async () => {} },
    phase: { current: () => 'active', onChange: () => () => {} },
  }
  return {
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

describe('back', () => {
  it('goes from the menu to the chat, to the list, and then leaves the app', async () => {
    const navigation = createNavigationContainerRef<Routes>()
    await render(<App device={deviceWith(server)} navigation={navigation} />)
    await waitFor(() => expect(navigation.isReady()).toBe(true))
    expect(navigation.canGoBack()).toBe(false)
    navigation.navigate('Chat', { name: 'harness' })
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chat'))
    navigation.navigate('Menu', { name: 'harness' })
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Menu'))
    navigation.goBack()
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chat'))
    navigation.goBack()
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chats'))
    expect(navigation.canGoBack()).toBe(false)
  })

  it('leaves a way back to the list after a push opens a chat', async () => {
    const navigation = createNavigationContainerRef<Routes>()
    await render(<App device={deviceWith(server)} navigation={navigation} />)
    await waitFor(() => expect(navigation.isReady()).toBe(true))
    navigation.navigate('Settings')
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Settings'))
    navigation.reset({ index: 1, routes: [{ name: 'Chats' }, { name: 'Chat', params: { name: 'pushed' } }] })
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chat'))
    navigation.goBack()
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chats'))
    expect(navigation.canGoBack()).toBe(false)
  })

  it('keeps the list order when states change', () => {
    const sessions = (state: 'idle' | 'permission'): Session[] => [
      { name: 'a', claude: { state: 'idle' } },
      { name: 'b', claude: { state } },
      { name: 'shell' },
    ]
    expect(listOrder(sessions('permission'), []).map((s) => s.name)).toEqual(listOrder(sessions('idle'), []).map((s) => s.name))
    expect(listOrder(sessions('idle'), []).map((s) => s.name)).toEqual(['a', 'b'])
  })

  it('says Answer for a question and Allow for a permission, with and without the status of the server', () => {
    const claude = { state: 'permission' as const, ask: { rid: 'r', kind: 'question', at: 1 } }
    expect(stateOf(claude).word).toBe('Answer')
    expect(stateOf({ ...claude, status: { key: 'question' } } as typeof claude).word).toBe('Answer')
    expect(stateOf({ ...claude, ask: { ...claude.ask, kind: 'permission' } }).word).toBe('Allow')
  })
})
