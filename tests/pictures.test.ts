import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { createApi, type Api } from '../src/core/api'
import type { Connection, DashState, Ports } from '../src/core/contract'
import { MissingPicture, pictureLoader } from '../src/core/pictures'

const ports = {
  async http({ url, ...init }) {
    const response = await fetch(url, init)
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      text: () => response.text(),
      stream: () => response.body as unknown as AsyncIterable<Uint8Array>,
    }
  },
  after(ms, fn) {
    const timer = setTimeout(fn, ms)
    return () => clearTimeout(timer)
  },
} as Ports

const HOME = { host: { home: '/home/demo' } } as DashState

function link(first: DashState | null) {
  let state = first
  const watchers = new Set<() => void>()
  const connection = {
    state: () => state,
    subscribe(fn: () => void) {
      watchers.add(fn)
      return () => watchers.delete(fn)
    },
  } as unknown as Connection
  return {
    connection,
    watchers,
    arrive(next: DashState) {
      state = next
      for (const watch of watchers) watch()
    },
  }
}

let server: ChildProcess
let api: Api

beforeAll(async () => {
  server = spawn('node', [join(import.meta.dir, '../tools/fixtures.js'), '0'], { stdio: ['ignore', 'pipe', 'inherit'] })
  const url = await new Promise<string>((done) => server.stdout!.once('data', (line) => done(String(line).trim())))
  api = createApi(ports, { url, token: 'fixture-token-'.padEnd(43, '0') })
})
afterAll(() => {
  server.kill()
})

const png = (bytes: ArrayBuffer) => Buffer.from(bytes, 1, 3).toString()

describe('pictures of a chat', () => {
  test('a full path and one from ~ load the same picture', async () => {
    const load = pictureLoader(ports, api, link(HOME).connection)
    const full = await load('/home/demo/Downloads/spring-cover.png')
    expect(png(full)).toBe('PNG')
    expect(await load('~/Downloads/spring-cover.png')).toEqual(full)
  })

  test('a path from ~ waits for the first state', async () => {
    const { connection, watchers, arrive } = link(null)
    const loading = pictureLoader(ports, api, connection)('~/Downloads/spring-cover.png')
    expect(watchers.size).toBe(1)
    arrive(HOME)
    expect(png(await loading)).toBe('PNG')
    expect(watchers.size).toBe(0)
  })

  test('a picture the dashboard does not have is missing, not failed', async () => {
    const load = pictureLoader(ports, api, link(HOME).connection)
    expect(await load('/tmp/shot.png').catch((error) => error)).toBeInstanceOf(MissingPicture)
    const refused = await load('shot.png').catch((error) => error)
    expect(refused).not.toBeInstanceOf(MissingPicture)
    expect(refused.message).toContain('400')
  })
})
