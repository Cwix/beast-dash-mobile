import type { Api } from './api'
import type { Ports } from './contract'
import type { IconRenderer } from './icons'
import { bytesOf } from './pictures'

export const SITE_ICON_SIZE = 64
export const IMAGES_AT_ONCE = 3

export class NoIcon extends Error {}

export interface Images<T = unknown> {
  get(name: string): T | undefined
  ask(name: string): void
  subscribe(fn: () => void): () => void
  clear(): void
}

export const NO_IMAGES: Images<never> = {
  get: () => undefined,
  ask: () => {},
  subscribe: () => () => {},
  clear: () => {},
}

export function createImages<T>(load: (name: string) => Promise<T>): Images<T> {
  const listeners = new Set<() => void>()
  let ready = new Map<string, T>()
  let asked = new Set<string>()
  let queue: string[] = []
  let busy = 0

  const pump = () => {
    while (busy < IMAGES_AT_ONCE && queue.length) {
      const name = queue.shift()!
      const [into, from] = [ready, asked]
      busy++
      load(name)
        .then(
          image => {
            into.set(name, image)
            if (into === ready) for (const fn of [...listeners]) fn()
          },
          error => {
            if (!(error instanceof NoIcon)) from.delete(name)
          },
        )
        .finally(() => {
          busy--
          pump()
        })
    }
  }

  return {
    get: name => ready.get(name),
    ask(name) {
      if (asked.has(name)) return
      asked.add(name)
      queue.push(name)
      pump()
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    clear() {
      ready = new Map()
      asked = new Set()
      queue = []
    },
  }
}

export const siteIconLoader = <T>(ports: Pick<Ports, 'http'>, api: () => Pick<Api, 'siteIconUrl' | 'headers'>, renderer: IconRenderer<T>) => async (host: string): Promise<T> => {
  const { siteIconUrl, headers } = api()
  const response = await ports.http({ method: 'GET', url: siteIconUrl(host), headers: headers() })
  if (response.status === 400 || response.status === 404) throw new NoIcon(host)
  if (response.status !== 200) throw new Error(`Icon failed (HTTP ${response.status})`)
  return renderer.decode(await renderer.render(await bytesOf(response), false, SITE_ICON_SIZE))
}
