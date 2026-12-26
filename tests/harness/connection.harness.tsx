import { afterAll, afterEach, beforeAll, describe, expect, it, waitFor } from 'nitro-ui-harness'
import { LINGER, pair } from '../../src/core/client'
import { createConnection } from '../../src/core/connection'
import type { Connection, Phase, Ports, Server } from '../../src/core/contract'
import { ports } from '../../src/platform/ports'

const URL = 'http://127.0.0.1:8799'
const CODE = 'BEAST234'

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
const press = (path: string) => fetch(`${URL}${path}`)

const phases = new Set<(phase: Phase) => void>()
const goTo = (phase: Phase) => {
  for (const fn of [...phases]) fn(phase)
}
const testPorts: Ports = {
  ...ports,
  phase: {
    current: () => 'active',
    onChange(fn) {
      phases.add(fn)
      return () => {
        phases.delete(fn)
      }
    },
  },
}

let server: Server
let connection: Connection | undefined

const connect = () => {
  connection = createConnection(testPorts)
  connection.start()
  return connection
}
const live = (target: Connection, timeout: number) => waitFor(() => expect(target.link()).toBe('live'), { timeout })

beforeAll(async () => {
  const paired = await pair(testPorts, URL, CODE, 'Harness')
  if ('error' in paired) throw new Error(paired.message)
  server = paired
})

afterEach(() => {
  connection?.stop()
  connection = undefined
})

afterAll(() => ports.secrets.write(null))

describe('ports', () => {
  it('keeps the server in the key store and not in the plain store', async () => {
    expect(await ports.secrets.read()).toEqual(server)
    for (const key of ['cache.state', 'cache.chats', 'server']) {
      expect((ports.kv.get(key) ?? '').includes(server.token)).toBe(false)
    }
    await ports.secrets.write(null)
    expect(await ports.secrets.read()).toBeNull()
    await ports.secrets.write(server)
    expect(await ports.secrets.read()).toEqual(server)
  })

  it('stores and removes a plain value', () => {
    ports.kv.set('harness', 'ž€😀')
    expect(ports.kv.get('harness')).toBe('ž€😀')
    ports.kv.remove('harness')
    expect(ports.kv.get('harness')).toBeNull()
  })

  it('makes a new id every time', () => {
    expect(ports.newId()).toMatch(/^[0-9a-f-]{36}$/)
    expect(ports.newId() === ports.newId()).toBe(false)
  })

  it('sends a write once when its answer is lost on a used connection', async () => {
    for (let i = 0; i < 3; i++) {
      const id = ports.newId()
      await (await press('/_lost?taken=0')).text()
      const lost = ports.http({
        method: 'POST',
        url: `${URL}/api/schedule-remove`,
        headers: { authorization: `Bearer ${server.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      await expect(lost).rejects.toThrow()
      const { posts } = await (await press('/_posts')).json() as { posts: { body: { id?: string } }[] }
      expect(posts.filter(post => post.body.id === id).length).toBe(1)
    }
  })

  it('hands over small stream chunks as they arrive', async () => {
    const abort = new AbortController()
    const response = await ports.http({
      method: 'GET',
      url: `${URL}/api/events`,
      headers: { authorization: `Bearer ${server.token}` },
      signal: abort.signal,
    })
    expect(response.status).toBe(200)
    const arrivals: number[] = []
    const started = ports.now()
    for await (const chunk of response.stream()) {
      expect(chunk.length).toBeGreaterThan(0)
      arrivals.push(ports.now() - started)
      if (ports.now() - started > 7000) break
    }
    abort.abort()
    expect(arrivals[0]).toBeLessThan(1000)
    expect(arrivals.filter(at => at > 1000 && at < 7000).length).toBeGreaterThanOrEqual(2)
  }, 20000)

  it('hands over the first chunk of a stream that then stays quiet', async () => {
    const abort = new AbortController()
    const started = ports.now()
    const response = await ports.http({
      method: 'GET',
      url: `${URL}/api/hl-live/claude-atlas-api`,
      headers: { authorization: `Bearer ${server.token}` },
      signal: abort.signal,
    })
    for await (const chunk of response.stream()) {
      expect(chunk.length).toBeGreaterThan(0)
      break
    }
    abort.abort()
    expect(ports.now() - started).toBeLessThan(1000)
  }, 20000)
})

describe('connection', () => {
  it('goes live and shows the chats', async () => {
    const target = connect()
    await live(target, 3000)
    expect(target.sessions().length).toBeGreaterThan(0)
    expect(target.savedAt()).toBeNull()
  })

  it('comes back after a dropped stream', async () => {
    const target = connect()
    await live(target, 3000)
    await press('/_drop')
    await waitFor(() => expect(target.link()).toBe('stale'), { timeout: 3000 })
    await live(target, 5000)
  }, 15000)

  it('takes a full state again after a missed patch', async () => {
    const target = connect()
    await live(target, 3000)
    const links: string[] = []
    target.subscribe(() => links.push(target.link()))
    await press('/_gap')
    await waitFor(() => expect(links).toContain('stale'), { timeout: 10000 })
    await live(target, 5000)
  }, 20000)

  it('is live within 2 s of coming back from the background', async () => {
    const target = connect()
    await live(target, 3000)
    goTo('background')
    await wait(LINGER + 500)
    expect(target.link()).toBe('stale')
    goTo('active')
    await live(target, 2000)
  }, 15000)

  it('replaces a stream that went silent while the app was away', async () => {
    const target = connect()
    await live(target, 3000)
    await press('/_hang')
    goTo('background')
    await wait(LINGER + 500)
    goTo('active')
    await live(target, 2000)
  }, 15000)

  it('notices a silent stream by itself', async () => {
    const target = connect()
    await live(target, 3000)
    await press('/_hang')
    await waitFor(() => expect(target.link()).toBe('stale'), { timeout: 50000 })
    await live(target, 5000)
  }, 70000)

  it('says unpaired when the server refuses the key', async () => {
    await ports.secrets.write({ ...server, token: 'x'.repeat(43) })
    const target = connect()
    await waitFor(() => expect(target.link()).toBe('unpaired'), { timeout: 3000 })
    await ports.secrets.write(server)
    target.retry()
    await live(target, 3000)
  }, 15000)
})
