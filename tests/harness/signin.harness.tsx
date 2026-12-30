import { createNavigationContainerRef } from '@react-navigation/core'
import { PasteButton } from 'app-bdchrome'
import { afterAll, beforeAll, describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { pair } from '../../src/core/client'
import type { Server } from '../../src/core/contract'
import type { PushStatus } from '../../src/core/push'
import { ports } from '../../src/platform/ports'
import { App, type Device, type Routes } from '../../src/ui/App'
import { createScreen, Tree } from './screen'

const URL = 'http://127.0.0.1:8799'
const CHAT = 'claude-atlas-api'
const HOLD = 5000
const TIMEOUT = 120000
const SLOW = { timeout: 30000 }

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })
const pose = async (name: string) => {
  await wait(800)
  console.log(`POSE ${name}`)
  await wait(HOLD)
}

const off: PushStatus = { state: 'off', message: '' }
const stored = new Map<string, string>()
const copied: string[] = []
let server: Server

const device: Device = {
  ports: {
    ...ports,
    kv: {
      get: (key) => stored.get(key) ?? null,
      set: (key, value) => void stored.set(key, value),
      remove: (key) => void stored.delete(key),
    },
    secrets: { read: async () => server, write: async () => {} },
  },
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
  copy: (text) => void copied.push(text),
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

const screen = createScreen()
const navigation = createNavigationContainerRef<Routes>()
const route = () => navigation.getCurrentRoute()?.name
const says = (words: string) => waitFor(() => expect(screen.text()).toContain(words), SLOW)
const expire = (session: string) => fetch(`${URL}/_expire?session=${session}`)

const openChat = async (name: string) => {
  await render(<Tree ref={screen.ref}><App device={device} navigation={navigation} /></Tree>)
  await waitFor(() => expect(navigation.isReady()).toBe(true), SLOW)
  navigation.navigate('Chat', { name })
}

beforeAll(async () => {
  const paired = await pair(ports, URL, 'BEAST234', 'Harness')
  if ('error' in paired) throw new Error(paired.message)
  server = paired
})

afterAll(async () => {
  await ports.secrets.write(null)
})

describe('signing in again', () => {
  it('goes from the card in the chat to the answered message', async () => {
    await expire(CHAT)
    await openChat(CHAT)
    await says('login expired')
    await pose('signin-card')
    await screen.tap('Sign in')
    await waitFor(() => expect(route()).toBe('SignIn'), SLOW)
    await screen.tap('Copy link', 30000)
    await waitFor(() => expect(screen.props(PasteButton).length).toBe(1), SLOW)
    await pose('signin-code')
    const state = /[?&]state=([^&]+)/.exec(copied.at(-1)!)![1]
    screen.props(PasteButton)[0]!.onPaste(`GOOD#${state}`)
    await says('Signed in')
    await pose('signin-done')
    await screen.tap('Send again')
    await waitFor(() => expect(route()).toBe('Chat'), SLOW)
    await waitFor(() => expect(screen.has('Dismiss')).toBe(false), SLOW)
    expect([...stored.values()].join('\n')).not.toContain('GOOD')
    expect([...stored.values()].join('\n')).not.toContain(state)
  }, TIMEOUT)

  it('stays open when the sheet is closed, and says why it failed', async () => {
    await expire(CHAT)
    await openChat(CHAT)
    await screen.tap('Sign in', 30000)
    await screen.tap('Copy link', 30000)
    navigation.goBack()
    await says('Sign-in is open')
    await pose('signin-open')
    await screen.tap('Continue')
    await waitFor(() => expect(screen.props(PasteButton).length).toBe(1), SLOW)
    const state = /[?&]state=([^&]+)/.exec(copied.at(-1)!)![1]
    screen.props(PasteButton)[0]!.onPaste(`WRONG#${state}`)
    await says('That code was not accepted')
    await pose('signin-failed')
    await screen.tap('Start again')
    await screen.tap('Cancel sign-in', 30000)
    await waitFor(() => expect(route()).toBe('Chat'), SLOW)
    await says('login expired')
  }, TIMEOUT)

  it('shows the code to enter for Codex', async () => {
    const made = await fetch(`${URL}/api/chat-new`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${server.token}` },
      body: JSON.stringify({ target: { kind: 'root' }, account: 'codex', text: 'Look at the tests' }),
    })
    const { name } = (await made.json()) as { name: string }
    await expire(name)
    await openChat(name)
    await screen.tap('Sign in', 30000)
    await says('ABCD-12345')
    await pose('signin-codex')
    await screen.tap('Cancel sign-in')
    await waitFor(() => expect(route()).toBe('Chat'), SLOW)
  }, TIMEOUT)

  it('is listed on the overview and in the settings', async () => {
    await expire(CHAT)
    await openChat(CHAT)
    navigation.goBack()
    await says('login expired')
    await pose('signin-overview')
    navigation.navigate('Settings')
    await waitFor(() => expect(route()).toBe('Settings'), SLOW)
    await says('login expired')
    await pose('signin-settings')
  }, TIMEOUT)
})
