import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { createApi, type Api } from '../src/core/api'
import type { Connection, DashState, Ports } from '../src/core/contract'
import { fileSource, MissingPicture, pictureLoader, pictureSize } from '../src/core/pictures'

const ports = {
  now: () => Date.now(),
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

  test('tells the size of a picture from its first bytes', async () => {
    const load = pictureLoader(ports, api, link(HOME).connection)
    expect(pictureSize(await load('~/Downloads/spring-poster.jpg'))).toEqual({ width: 900, height: 1400 })
    const cover = Buffer.from(await load('~/Downloads/spring-cover.png'))
    expect(pictureSize(await load('~/Downloads/spring-cover.png'))).toEqual({ width: cover.readUInt32BE(16), height: cover.readUInt32BE(20) })
    const gif = Buffer.from('474946383961400020000000', 'hex')
    expect(pictureSize(new Uint8Array(gif).buffer)).toEqual({ width: 64, height: 32 })
    const turned = Buffer.from('ffd8ffe100224578696600004d4d002a00000008000101120003000000010006000000000000ffc0001108001000200000000000', 'hex')
    expect(pictureSize(new Uint8Array(turned).buffer)).toEqual({ width: 16, height: 32 })
    const webp = Buffer.from('524946460000000057454250565038580a00000000000000630000310000', 'hex')
    expect(pictureSize(new Uint8Array(webp).buffer)).toEqual({ width: 100, height: 50 })
    expect(pictureSize(new ArrayBuffer(3))).toBeNull()
  })

  test('gives the address of a video, and says when it is gone', async () => {
    const { connection } = link(HOME)
    const { url, headers, name } = await fileSource(api, connection, '~/Downloads/spring-teaser.mp4')
    expect(name).toBe('spring-teaser.mp4')
    expect((await fetch(url, { headers })).status).toBe(200)
    expect(await fileSource(api, connection, '/tmp/gone.mp4').catch((error) => error)).toBeInstanceOf(MissingPicture)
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

  test('a lost connection or a server error leaves a picture failed, never missing', async () => {
    const answers = [
      () => Promise.reject(new Error('Network request failed')),
      () => Promise.resolve({ status: 500, headers: {}, text: async () => '', stream: () => (async function* () {})() }),
      () => Promise.resolve({ status: 502, headers: {}, text: async () => '', stream: () => (async function* () {})() }),
    ]
    for (const http of answers) {
      const error = await pictureLoader({ ...ports, http }, api, link(HOME).connection)('/tmp/shot.png').catch((failure) => failure)
      expect(error).toBeInstanceOf(Error)
      expect(error).not.toBeInstanceOf(MissingPicture)
    }
  })
})
