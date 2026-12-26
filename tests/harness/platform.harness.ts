import { BDPlatform } from 'app-bdplatform'
import { afterEach, describe, expect, it } from 'nitro-ui-harness'

const KEY = 'harness'
const platform = new BDPlatform()

describe('BDPlatform', () => {
  afterEach(() => platform.writeSecret(KEY, undefined))

  it('writes, reads, replaces and deletes a secret', async () => {
    expect(await platform.readSecret(KEY)).toBeUndefined()
    await platform.writeSecret(KEY, 'first')
    expect(await platform.readSecret(KEY)).toBe('first')
    await platform.writeSecret(KEY, 'žuti 🐾 "token"')
    expect(await platform.readSecret(KEY)).toBe('žuti 🐾 "token"')
    expect(await new BDPlatform().readSecret(KEY)).toBe('žuti 🐾 "token"')
    await platform.writeSecret(KEY, undefined)
    expect(await platform.readSecret(KEY)).toBeUndefined()
  })

  it('deletes a secret that is not there', async () => {
    await platform.writeSecret('missing', undefined)
    expect(await platform.readSecret('missing')).toBeUndefined()
  })

  it('makes a different id every time', () => {
    const ids = Array.from({ length: 1000 }, () => platform.randomId())
    expect(new Set(ids).size).toBe(1000)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  it('takes a text for the clipboard', () => {
    platform.copyText('Beast harness clipboard')
  })
})
