import { describe, expect, test } from 'bun:test'
import type { HttpRequest } from '../src/core/contract'
import { createImages, IMAGES_AT_ONCE, NoIcon, SITE_ICON_SIZE, siteIconLoader } from '../src/core/siteIcons'

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

function setup() {
  const waiting = new Map<string, { give(image: string): void; fail(error: Error): void }>()
  const asked: string[] = []
  const images = createImages((name) => {
    asked.push(name)
    return new Promise<string>((give, fail) => waiting.set(name, { give, fail }))
  })
  return { images, asked, waiting }
}

describe('images asked for by name', () => {
  test('are loaded once, a few at a time', async () => {
    const { images, asked, waiting } = setup()
    let told = 0
    images.subscribe(() => told++)
    for (const name of ['a', 'a', 'b', 'c', 'd']) images.ask(name)
    expect(asked).toEqual(['a', 'b', 'c'])
    expect(asked).toHaveLength(IMAGES_AT_ONCE)
    waiting.get('a')!.give('image a')
    await settle()
    expect(asked).toEqual(['a', 'b', 'c', 'd'])
    expect([images.get('a'), images.get('b'), told]).toEqual(['image a', undefined, 1])
  })

  test('are asked for again after a lost connection, not after a site without one', async () => {
    const { images, asked, waiting } = setup()
    images.ask('lost')
    images.ask('none')
    waiting.get('lost')!.fail(new Error('No connection'))
    waiting.get('none')!.fail(new NoIcon())
    await settle()
    images.ask('lost')
    images.ask('none')
    expect(asked).toEqual(['lost', 'none', 'lost'])
  })

  test('of another server do not come back after a clear', async () => {
    const { images, asked, waiting } = setup()
    let told = 0
    images.subscribe(() => told++)
    images.ask('a')
    const old = waiting.get('a')!
    images.clear()
    images.ask('a')
    old.give('old')
    await settle()
    expect([images.get('a'), told]).toEqual([undefined, 0])
    waiting.get('a')!.give('new')
    await settle()
    expect([images.get('a'), told, asked.length]).toEqual(['new', 1, 2])
  })
})

describe('the icon of a site', () => {
  const load = (status: number) => {
    const requests: HttpRequest[] = []
    const http = async (request: HttpRequest) => {
      requests.push(request)
      return { status, headers: {}, text: async () => '', stream: () => (async function* () { yield new Uint8Array([1, 2]); yield new Uint8Array([3]) })() }
    }
    const api = { siteIconUrl: (host: string) => `https://home.ts.net/api/site-icon?host=${host}`, headers: () => ({ authorization: 'Bearer t' }) }
    const renderer = {
      render: async (bytes: ArrayBuffer, svg: boolean, size: number) => (expect([[...new Uint8Array(bytes)], svg, size]).toEqual([[1, 2, 3], false, SITE_ICON_SIZE]), bytes),
      decode: async (bytes: ArrayBuffer) => bytes.byteLength,
    }
    return { requests, icon: siteIconLoader({ http }, () => api, renderer)('a.com') }
  }

  test('comes through the paired server', async () => {
    const { requests, icon } = load(200)
    expect(await icon).toBe(3)
    expect(requests).toEqual([{ method: 'GET', url: 'https://home.ts.net/api/site-icon?host=a.com', headers: { authorization: 'Bearer t' } }])
  })

  test('is missing for good on 400 and 404, and only for now on 503', async () => {
    for (const status of [400, 404]) expect(await load(status).icon.catch((error) => error)).toBeInstanceOf(NoIcon)
    expect(await load(503).icon.catch((error) => error)).not.toBeInstanceOf(NoIcon)
  })
})
