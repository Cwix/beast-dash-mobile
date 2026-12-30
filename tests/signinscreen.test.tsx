import { afterEach, describe, expect, mock, test } from 'bun:test'
import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { ComponentProps, ReactNode } from 'react'
import type { Reply } from '../src/core/api'
import type { Auth, DashState, SignInRun } from '../src/core/contract'
import { createSignIns } from '../src/core/signin'

type Node = { type: string; props: Record<string, any>; children: Node[] }

class Tap {
  onTap?: () => void
}
class Hold {
  onLongPress?: (event: { state: string }, view: unknown) => void
}

const openURL = mock(async (_: string) => {})
const field = { text: '', isFocused: false, setText(text: string) { field.text = text } }

mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' } }))
mock.module('nitro-ui-glass', () => ({ isLiquidGlassSupported: false, LiquidGlassContainerView: 'View', LiquidGlassView: 'View' }))
mock.module('nitro-links', () => ({ Linking: { openURL } }))
mock.module('app-bdtext', () => ({ RichText: 'RichText' }))
mock.module('app-bdchrome', () => ({
  Accessible: 'Accessible', Dots: 'Dots', PasteButton: 'PasteButton', Shimmer: 'Shimmer', ShowPage: 'ShowPage', Spinner: 'Spinner', Wave: 'Wave',
  BDChrome: { osVersion: () => 26, fontScale: () => 1, reduceMotion: () => false, reduceTransparency: () => false, haptic: () => {}, setMasked: () => {}, finishComposing: () => {} },
}))
mock.module('nitro-ui-renderer/hybrids', () => ({ ImageFactory: {}, ImageLoader: class {} }))
mock.module('nitro-ui-renderer', () => ({
  AnimationCurve: {}, GestureRecognizerState: { Began: 'began' }, Keyboard: { dismiss: () => {} }, ListDataSource: class { replaceData() {} },
  Image: 'Image', List: 'List', ScrollView: 'ScrollView', ScrollViewContent: 'ScrollViewContent', Text: 'Text', TextInput: 'TextInput', View: 'View',
  LongPressGestureRecognizer: Hold, TapGestureRecognizer: Tap,
  useKeyboardInset: () => 0, useSafeAreaInsets: () => ({ top: 59, right: 0, bottom: 34, left: 0 }), useViewSize: () => ({ ref: () => {}, size: { width: 390, height: 60 } }),
}))

const { SignIn } = await import('../src/ui/SignIn')
const fromRenderer = createRequire(realpathSync(new URL('../node_modules/nitro-ui-renderer/package.json', import.meta.url).pathname))
const createReconciler = fromRenderer('react-reconciler')

const put = (parent: Node, child: Node, before?: Node) => {
  const others = parent.children.filter(node => node !== child)
  others.splice(before ? others.indexOf(before) : others.length, 0, child)
  parent.children = others
}
const drop = (parent: Node, child: Node) => {
  parent.children = parent.children.filter(node => node !== child)
}
const nothing = () => {}
const reconciler = createReconciler({
  supportsMutation: true, supportsMicrotasks: true, isPrimaryRenderer: true, noTimeout: -1, NotPendingTransition: null, HostTransitionContext: { $$typeof: Symbol.for('react.context'), _currentValue: null, _currentValue2: null },
  createInstance: (type: string, props: Node['props']): Node => ({ type, props, children: [] }),
  shouldSetTextContent: (type: string) => type === 'Text',
  appendInitialChild: put, appendChild: put, appendChildToContainer: put, insertBefore: put, insertInContainerBefore: put,
  removeChild: drop, removeChildFromContainer: drop,
  clearContainer: (root: Node) => { root.children = [] },
  commitUpdate: (node: Node, _type: string, _before: unknown, props: Node['props']) => { node.props = props },
  finalizeInitialChildren: () => false, getRootHostContext: () => ({}), getChildHostContext: (parent: unknown) => parent,
  getPublicInstance: (node: Node) => (node.type === 'TextInput' ? field : node),
  prepareForCommit: () => null, resetAfterCommit: nothing, detachDeletedInstance: nothing, preparePortalMount: nothing,
  scheduleTimeout: setTimeout, cancelTimeout: clearTimeout, scheduleMicrotask: queueMicrotask,
  setCurrentUpdatePriority: nothing, getCurrentUpdatePriority: () => 2, resolveUpdatePriority: () => 2,
  shouldAttemptEagerTransition: () => false, trackSchedulerEvent: nothing, resolveEventTimeStamp: () => -1.1, resolveEventType: () => null, requestPostPaintCallback: nothing,
  maySuspendCommit: () => false, preloadInstance: () => true, startSuspendingCommit: nothing, suspendInstance: nothing, waitForCommitToBeReady: () => null,
})

const every = (node: Node): Node[] => [node, ...node.children.flatMap(every)]
const wait = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms))

const open: (() => void)[] = []
afterEach(() => {
  for (const close of open.splice(0)) close()
  field.text = ''
  openURL.mockClear()
})

const PAGE = 'https://claude.com/cai/oauth/authorize?code=true&client_id=demo&state=s1'
const CODE = 'abc123#s1'
const run = (state: string, more: Partial<SignInRun> = {}): SignInRun => ({ id: 'l1', state, url: PAGE, deviceCode: null, endsAt: Date.now() + 600_000, message: '', ...more })

function sheet(first: Partial<Auth> = {}, chat?: string, running = false) {
  const listeners = new Set<() => void>()
  const calls: string[] = []
  const closed = mock(nothing)
  const copied = mock((_: string) => {})
  const login = first.login ?? run('waiting')
  let auth: Auth = { provider: 'claude', loggedIn: false, needsLogin: true, retry: [], ...first, login: running ? login : run('starting', { url: null }) }
  const dashOf = () => ({ settings: { accountLabels: { personal: 'Personal' } }, claude: { auth: { personal: auth } } }) as unknown as DashState
  let dash = dashOf()
  const answer = async <T,>(call: string, data: T): Promise<Reply<T>> => {
    calls.push(call)
    return { ok: true, status: 200, data }
  }
  const connection = {
    link: () => 'live' as const,
    state: () => dash,
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    retry: nothing,
  }
  const signIns = createSignIns({
    api: {
      signInStart: account => answer(`start ${account}`, { ok: true, login: run('starting') }),
      signInCode: (account, id, code) => answer(`code ${account} ${id} ${code}`, { ok: true }),
      signInCancel: account => answer(`cancel ${account}`, { ok: true }),
      sendFailed: session => answer(`send ${session}`, { ok: true }),
    },
    connection,
    ports: { after: () => nothing },
  })
  const root: Node = { type: 'root', props: {}, children: [] }
  const fiber = reconciler.createContainer(root, 1, null, false, null, '', console.error, console.error, console.error, null)
  const flush = () => {
    reconciler.flushSyncWork()
    reconciler.flushPassiveEffects()
  }
  const show = (next: ReactNode) => {
    reconciler.updateContainerSync(next, fiber, null, null)
    flush()
  }
  open.push(() => show(null))
  show(<SignIn {...({ account: 'personal', chat, connection, signIns, copy: copied, onClose: closed } as unknown as ComponentProps<typeof SignIn>)} />)
  const nodes = () => every(root)
  const named = (label: string) => nodes().find(node => node.type === 'Accessible' && node.props.label === label)
  const node = (type: string) => nodes().find(one => one.type === type)
  const push = (change: Partial<Auth>) => {
    auth = { ...auth, ...change }
    dash = dashOf()
    for (const fn of [...listeners]) fn()
    flush()
  }
  if (!running) push({ login })
  return {
    calls,
    closed,
    copied,
    flush,
    node,
    tree: () => JSON.stringify(root, (key, value) => (key === 'ref' || key === '_owner' ? undefined : value)),
    has: (label: string) => named(label) !== undefined,
    says: (words: string) => nodes().some(one => one.type === 'Text' && one.props.children === words),
    tap(label: string) {
      for (const one of every(named(label)!).flatMap(each => (each.props.gestureRecognizers ?? []) as unknown[])) if (one instanceof Tap) one.onTap?.()
      flush()
    },
    paste(text: string) {
      node('PasteButton')!.props.onPaste(text)
      flush()
    },
    type(text: string) {
      field.text = text
      node('TextInput')!.props.onTextChanged({ text })
      flush()
    },
    push,
    close: () => show(null),
  }
}

describe('the sign-in screen', () => {
  test('waits with the page first, and asks for the code once it was opened', () => {
    const p = sheet()
    expect(p.says('Personal')).toBe(true)
    expect(p.node('PasteButton')).toBeUndefined()
    expect(p.node('TextInput')).toBeUndefined()
    p.tap('Open sign-in page')
    expect(openURL.mock.calls).toEqual([[PAGE]])
    expect(p.node('PasteButton')).toBeDefined()
    expect(p.node('TextInput')!.props.placeholder).toBe('Code from the page')
    expect(p.has('Open page again')).toBe(true)
  })

  test('opened again while it runs asks for the code at once', () => {
    const p = sheet({}, undefined, true)
    expect(p.node('PasteButton')).toBeDefined()
    expect(p.has('Open page again')).toBe(true)
    expect(p.calls).toEqual([])
  })

  test('asks for the code after the link was copied', () => {
    const p = sheet()
    p.tap('Copy link')
    expect(p.copied.mock.calls).toEqual([[PAGE]])
    expect(p.node('PasteButton')).toBeDefined()
  })

  test('can be cancelled while the code is checked', async () => {
    const p = sheet({}, undefined, true)
    p.paste(CODE)
    p.tap('Cancel sign-in')
    await wait()
    expect(p.calls).toEqual([`code personal l1 ${CODE}`, 'cancel personal'])
  })

  test('forgets a typed code when that sign-in ended', () => {
    const p = sheet({}, undefined, true)
    p.type(CODE)
    expect(p.has('Continue')).toBe(true)
    p.push({ login: run('expired') })
    p.push({ login: { ...run('waiting'), id: 'l2' } })
    expect(p.node('PasteButton')).toBeDefined()
    expect(p.has('Continue')).toBe(false)
  })

  test('offers to sign in when nothing runs', async () => {
    const p = sheet({}, undefined, true)
    p.push({ login: null })
    p.push({ login: run('ok') })
    p.tap('Sign in')
    await wait()
    expect(p.calls).toEqual(['start personal'])
  })

  test('sends a pasted code once and does not keep it on the screen', async () => {
    const p = sheet()
    p.tap('Open sign-in page')
    p.paste(CODE)
    p.paste(CODE)
    await wait()
    p.flush()
    expect(p.calls).toEqual([`code personal l1 ${CODE}`])
    expect(p.says('Checking the code…')).toBe(true)
    expect(p.tree()).not.toContain('abc123')
  })

  test('sends a typed code with Continue and empties the field', async () => {
    const p = sheet()
    p.tap('Open sign-in page')
    p.type(CODE)
    expect(p.calls).toEqual([])
    p.tap('Continue')
    await wait()
    expect(p.calls).toEqual([`code personal l1 ${CODE}`])
    expect(field.text).toBe('')
  })

  test('says what is wrong with a code and keeps it on the phone', () => {
    const p = sheet()
    p.tap('Open sign-in page')
    p.paste('abc123#s0')
    expect(p.says('This code is from an earlier page. Open the sign-in page again.')).toBe(true)
    expect(p.calls).toEqual([])
  })

  test('that failed says why and starts again', async () => {
    const p = sheet()
    p.push({ login: run('error', { message: 'Login failed: not accepted' }) })
    expect(p.says('Login failed: not accepted')).toBe(true)
    p.tap('Start again')
    await wait()
    expect(p.calls).toEqual(['start personal'])
  })

  test('that worked offers to send again, in this chat or in all of them', async () => {
    const p = sheet({}, 'claude-a')
    p.push({ loggedIn: true, needsLogin: false, login: run('ok'), retry: ['claude-a', 'claude-b'] })
    expect(p.says('Signed in')).toBe(true)
    expect(p.has('Send again in all 2 chats')).toBe(true)
    p.tap('Send again')
    await wait()
    expect(p.calls).toEqual(['send claude-a'])
  })

  test('that worked with nothing to send closes by itself', async () => {
    const p = sheet()
    p.push({ loggedIn: true, needsLogin: false, login: run('ok') })
    expect(p.has('Send again')).toBe(false)
    await wait(2_050)
    expect(p.closed).toHaveBeenCalledTimes(1)
  })

  test('of Codex shows the code to enter and copies it with the page', () => {
    const p = sheet({ provider: 'codex', login: run('waiting', { url: 'https://auth.openai.com/codex/device', deviceCode: 'ABCD-12345' }) })
    expect(p.says('Sign in to Codex')).toBe(true)
    expect(p.says('Waiting for you to sign in')).toBe(true)
    expect(p.node('RichText')!.props.runs[0].text).toBe('ABCD-12345')
    p.tap('Copy code and open page')
    expect(p.copied.mock.calls).toEqual([['ABCD-12345']])
    expect(openURL.mock.calls).toEqual([['https://auth.openai.com/codex/device']])
    expect(p.node('TextInput')).toBeUndefined()
  })

  test('is cancelled only by its button, not by closing it', async () => {
    const p = sheet()
    p.close()
    await wait()
    expect(p.calls).toEqual([])
    const q = sheet()
    q.tap('Cancel sign-in')
    await wait()
    expect(q.calls).toEqual(['cancel personal'])
    expect(q.closed).toHaveBeenCalledTimes(1)
  })
})
