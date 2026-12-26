import { BDPlatform } from 'app-bdplatform'
import { MMKV } from 'nitro-mmkv'
import { Application } from 'nitro-ui-core'
import { NotSecureError } from '../core/client'
import type { Phase, Ports } from '../core/contract'

const SERVER = 'server'

const platform = new BDPlatform()
const storage = new MMKV({ id: 'beast' })

const phase = (): Phase => (Application.state === 'background' ? 'background' : 'active')

export const copyText = (text: string) => platform.copyText(text)

export const ports: Ports = {
  async http({ method, url, headers, body, signal }) {
    if (!__DEV__ && !url.startsWith('https://')) throw new NotSecureError()
    const response = await fetch(url, { method, headers, body, signal, credentials: 'omit' })
    const received: Record<string, string> = {}
    response.headers.forEach((value, name) => {
      received[name] = value
    })
    return {
      status: response.status,
      headers: received,
      text: () => response.text(),
      stream() {
        if (!response.body) throw new Error('The answer has no body')
        return response.body
      },
    }
  },
  now: () => Date.now(),
  after(ms, fn) {
    const timer = setTimeout(fn, ms)
    return () => clearTimeout(timer)
  },
  newId: () => platform.randomId(),
  kv: {
    get: key => storage.getString(key) ?? null,
    set: (key, value) => storage.set(key, value),
    remove: key => {
      storage.remove(key)
    },
  },
  secrets: {
    async read() {
      const saved = await platform.readSecret(SERVER)
      return saved === undefined ? null : JSON.parse(saved)
    },
    write: server => platform.writeSecret(SERVER, server === null ? undefined : JSON.stringify(server)),
  },
  phase: {
    current: phase,
    onChange(fn) {
      let last = phase()
      const subscription = Application.addOnStateChangedListener(() => {
        const next = phase()
        if (next === last) return
        last = next
        fn(next)
      })
      return () => subscription.remove()
    },
  },
}
