import { BDPush } from 'app-bdpush'
import { useEffect, useRef } from 'react'
import { createPush, type NativePush } from '../core/push'
import { ports } from './ports'

const bridge = new BDPush()

const native: NativePush = {
  register: ask => bridge.registerPhone(ask),
  unregister: () => bridge.unregisterPhone(),
  takeOpened: () => bridge.takeOpened(),
  onOpened(fn) {
    const subscription = bridge.addOnOpenedListener(fn)
    return () => subscription.remove()
  },
  setActiveChat: session => bridge.setActiveChat(session),
  clear: session => bridge.clear(session),
}

let open: (session: string | null) => void = () => {}

export const push = createPush({
  native,
  kv: ports.kv,
  phase: ports.phase,
  now: ports.now,
  open: session => open(session),
})

export interface PushScreen {
  ready: boolean
  supported: boolean
  chat: string | null
  open(session: string | null): void
}

export function usePush({ ready, supported, chat, open: openChat }: PushScreen) {
  const latest = useRef(openChat)
  latest.current = openChat

  useEffect(() => {
    open = session => latest.current(session)
    return push.start()
  }, [])
  useEffect(() => push.setReady(ready, supported), [ready, supported])
  useEffect(() => push.showChat(chat), [chat])
}
