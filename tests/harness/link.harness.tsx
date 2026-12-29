import { useLayoutEffect } from 'react'
import { createNavigationContainerRef } from '@react-navigation/core'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import type { Ports, Server } from '../../src/core/contract'
import type { PushStatus } from '../../src/core/push'
import { App, type Device, type Routes } from '../../src/ui/App'
import { createScreen, Tree } from './screen'

const server: Server = { url: 'http://127.0.0.1:9', token: 'harness', deviceId: 'harness', name: 'fixtures' }
const link = 'beastdash://pair?address=https%3A%2F%2Fnew.example.com&code=ABCD-2345'
const off: PushStatus = { state: 'off', message: '' }

const deviceWith = (saved: Server | null, requests: string[]): Device => {
  const stored = new Map<string, string>()
  const ports: Ports = {
    http({ url }) {
      requests.push(url)
      return new Promise(() => {})
    },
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

const atStart = (receive: (url: string) => void) => useLayoutEffect(() => receive(link), [receive])

describe('a pairing link', () => {
  it('opens the question over the menu of a chat, and going back keeps the chat', async () => {
    const requests: string[] = []
    const navigation = createNavigationContainerRef<Routes>()
    let send: (url: string) => void = () => {}
    const useLinks = (receive: (url: string) => void) => {
      send = receive
    }
    await render(<App device={deviceWith(server, requests)} navigation={navigation} useLinks={useLinks} />)
    await waitFor(() => expect(navigation.isReady()).toBe(true))
    navigation.navigate('Chat', { name: 'harness' })
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chat'))
    navigation.navigate('Menu', { name: 'harness' })
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Menu'))
    send(link)
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Pair'))
    navigation.goBack()
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Menu'))
    navigation.goBack()
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chat'))
    expect(requests.filter((url) => url.startsWith('https://new.example.com'))).toEqual([])
  })

  it('that started the app of a paired phone asks over the list, and going back lands there', async () => {
    const requests: string[] = []
    const screen = createScreen()
    const navigation = createNavigationContainerRef<Routes>()
    await render(<Tree ref={screen.ref}><App device={deviceWith(server, requests)} navigation={navigation} useLinks={atStart} /></Tree>)
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Pair'), { timeout: 3000 })
    await waitFor(() => expect(screen.text()).toContain('Connect to another Beast Dash?'))
    navigation.goBack()
    await waitFor(() => expect(navigation.getCurrentRoute()?.name).toBe('Chats'))
    expect(navigation.canGoBack()).toBe(false)
    expect(requests.filter((url) => url.startsWith('https://new.example.com'))).toEqual([])
  })

  it('that started the app of a phone without a server fills the connect screen and sends nothing', async () => {
    const requests: string[] = []
    const screen = createScreen()
    await render(<Tree ref={screen.ref}><App device={deviceWith(null, requests)} useLinks={atStart} /></Tree>)
    await waitFor(() => {
      expect(screen.text()).toContain('The address and the code are filled in.')
      expect(screen.text()).toContain('https://new.example.com')
      expect(screen.has('Connect')).toBe(true)
    }, { timeout: 3000 })
    expect(requests).toEqual([])
  })
})
