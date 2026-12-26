import { BDMedia } from 'app-bdmedia'
import { afterEach, beforeEach, describe, expect, it, waitFor } from 'nitro-ui-harness'
import { ImageFactory } from 'nitro-ui-renderer/hybrids'

const URL = 'http://127.0.0.1:8799'
const TARGET = `${URL}/api/paste-image?ext=jpg&session=harness`
const HEADERS = { Authorization: `Bearer ${'fixture-token-'.padEnd(43, '0')}` }
const media = new BDMedia()
let uri = ''

describe('BDMedia', () => {
  beforeEach(async () => {
    const image = ImageFactory.createBlankImage(2000, 2000, false, { r: 1, g: 0.5, b: 0 })
    const path = await image.saveToTemporaryFileAsync('jpg', 90)
    uri = path.startsWith('file://') ? path : `file://${path}`
  })

  afterEach(() => media.discard(uri))

  it('reads the size of a file and removes it', () => {
    expect(media.fileSize(uri)).toBeGreaterThan(0)
    media.discard(uri)
    expect(media.fileSize(uri)).toBe(0)
  })

  it('uploads a file from disk with its headers and reports progress', async () => {
    const size = media.fileSize(uri)
    let progress = [0, 0]
    const reply = await media.upload('one', uri, TARGET, HEADERS, (sent, total) => {
      progress = [sent, total]
    })
    expect(reply.status).toBe(200)
    expect(JSON.parse(reply.body).ok).toBe(true)
    await waitFor(() => expect(progress).toEqual([size, size]))
    const { posts } = await (await fetch(`${URL}/_posts?all=1&clear=1`)).json() as { posts: { body: { size: number } }[] }
    expect(posts.at(-1)?.body.size).toBe(size)
  })

  it('answers with the status when the token is refused', async () => {
    const reply = await media.upload('two', uri, TARGET, {}, () => {})
    expect(reply.status).toBe(401)
  })

  it('cancels one upload', async () => {
    await fetch(`${URL}/_slow?ms=3000`)
    try {
      let sent = 0
      const upload = media.upload('three', uri, TARGET, HEADERS, (done) => {
        sent = done
      })
      const settled = upload.then(() => 'uploaded', () => 'cancelled')
      await waitFor(() => expect(sent).toBeGreaterThan(0))
      const started = Date.now()
      media.cancelUpload('three')
      expect(await settled).toBe('cancelled')
      expect(Date.now() - started).toBeLessThan(2000)
    } finally {
      await fetch(`${URL}/_slow?ms=0`)
    }
  }, 15000)
})
