import { describe, expect, test } from 'bun:test'
import { createAttachments, UPLOAD_MAX, type PickedFile, type Transfer, type UploadReply } from '../src/core/attachments'
import type { OutboxItem, Server } from '../src/core/contract'

const server: Server = { url: 'https://dash.test', token: 'tok', deviceId: 'd1', name: 'Test' }

const photo: PickedFile = { uri: 'file:///cache/a.jpg', name: 'IMG_1.jpg', size: 400_000, mime: 'image/jpeg' }
const log: PickedFile = { uri: 'file:///cache/b.log', name: 'run 1.LOG', size: 60_000_000, mime: 'text/plain' }

interface Running {
  id: string
  url: string
  headers: Record<string, string>
  progress(sent: number, total: number): void
  reply(status: number, body: unknown): Promise<void>
  fail(): Promise<void>
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function setup(paired = true) {
  const uploads: Running[] = []
  const cancelled: string[] = []
  const discarded: string[] = []
  const delivered: string[] = []
  const media: Transfer = {
    upload: (id, _uri, url, headers, onProgress) =>
      new Promise<UploadReply>((resolve, reject) => {
        uploads.push({
          id,
          url,
          headers,
          progress: onProgress,
          async reply(status, body) {
            resolve({ status, body: JSON.stringify(body) })
            await tick()
          },
          async fail() {
            reject(new Error('lost'))
            await tick()
          },
        })
      }),
    cancelUpload: (id) => cancelled.push(id),
    discard: (uri) => discarded.push(uri),
  }
  let n = 0
  const attachments = createAttachments('claude-demo', { media, server: () => (paired ? server : null), newId: () => `id${++n}` })
  const deliver = (state: OutboxItem['state']) => async (text: string): Promise<OutboxItem> => {
    delivered.push(text)
    return { id: 'o1', session: 'claude-demo', text, mode: 'now', state, at: 0, error: null }
  }
  return { attachments, uploads, cancelled, discarded, delivered, deliver }
}

const done = (path: string) => ({ ok: true, path, size: 1 })

describe('attachments', () => {
  test('uploads images as jpg and other files under their name, with the token', () => {
    const { attachments, uploads } = setup()
    attachments.add([photo, log])
    expect(uploads[0]!.url).toBe('https://dash.test/api/paste-image?ext=jpg&session=claude-demo')
    expect(uploads[1]!.url).toBe('https://dash.test/api/paste-image?ext=log&name=run%201.LOG&session=claude-demo')
    expect(uploads[0]!.headers.authorization).toBe('Bearer tok')
  })

  test('reports progress', () => {
    const { attachments, uploads } = setup()
    attachments.add([photo])
    uploads[0]!.progress(100, 400)
    expect(attachments.list()[0]!.progress).toBe(0.25)
  })

  test('send waits for the uploads and adds the paths to the text', async () => {
    const { attachments, uploads, delivered, discarded, deliver } = setup()
    attachments.add([photo, log])
    const sent = attachments.send(() => ' look ', deliver('sent'))
    await tick()
    expect(attachments.waiting()).toBe(true)
    await uploads[1]!.reply(200, done('/p/run-1.LOG'))
    expect(delivered).toEqual([])
    await uploads[0]!.reply(200, done('/p/paste.jpg'))
    expect((await sent).sent).toBe(true)
    expect(delivered).toEqual(['look /p/paste.jpg /p/run-1.LOG'])
    expect(attachments.list()).toEqual([])
    expect(discarded).toEqual([photo.uri, log.uri])
  })

  test('a failed upload keeps the text, can be tried again and then goes out', async () => {
    const { attachments, uploads, delivered, deliver } = setup()
    let text = 'look'
    attachments.add([photo])
    const first = attachments.send(() => text, deliver('sent'))
    await tick()
    await uploads[0]!.fail()
    expect(await first).toEqual({ sent: false, reason: 'failed' })
    expect(delivered).toEqual([])
    expect(text).toBe('look')
    expect(attachments.list()[0]).toMatchObject({ state: 'failed', canRetry: true, error: 'Upload failed' })
    attachments.retry(attachments.list()[0]!.id)
    await uploads[1]!.reply(200, done('/p/a.jpg'))
    text = 'look again'
    await attachments.send(() => text, deliver('sent'))
    expect(delivered).toEqual(['look again /p/a.jpg'])
  })

  test('a refused upload shows what the server said', async () => {
    const { attachments, uploads } = setup()
    attachments.add([photo, photo])
    await uploads[0]!.reply(500, { error: 'write failed' })
    await uploads[1]!.reply(401, { pair: true })
    expect(attachments.list().map((item) => item.error)).toEqual(['write failed', 'Not paired'])
  })

  test('a file over the limit is not uploaded and cannot be retried', async () => {
    const { attachments, uploads, deliver } = setup()
    attachments.add([{ ...log, size: UPLOAD_MAX + 1 }])
    expect(uploads.length).toBe(0)
    attachments.retry(attachments.list()[0]!.id)
    expect(uploads.length).toBe(0)
    expect(await attachments.send(() => 'x', deliver('sent'))).toEqual({ sent: false, reason: 'failed' })
  })

  test('removing an upload cancels it and stops a waiting send', async () => {
    const { attachments, uploads, cancelled, discarded, delivered, deliver } = setup()
    attachments.add([photo])
    const sent = attachments.send(() => 'look', deliver('sent'))
    await tick()
    attachments.remove(attachments.list()[0]!.id)
    expect(await sent).toEqual({ sent: false, reason: 'cancelled' })
    expect(cancelled).toEqual([uploads[0]!.id])
    expect(discarded).toEqual([photo.uri])
    await uploads[0]!.reply(200, done('/p/a.jpg'))
    expect(attachments.list()).toEqual([])
    expect(delivered).toEqual([])
  })

  test('cancelling the send leaves the uploads running', async () => {
    const { attachments, uploads, cancelled, deliver } = setup()
    attachments.add([photo])
    const sent = attachments.send(() => 'look', deliver('sent'))
    await tick()
    attachments.cancelSend()
    expect(await sent).toEqual({ sent: false, reason: 'cancelled' })
    expect(cancelled).toEqual([])
    await uploads[0]!.reply(200, done('/p/a.jpg'))
    expect(attachments.list()[0]!.state).toBe('done')
  })

  test('a second send while one waits does nothing', async () => {
    const { attachments, uploads, delivered, deliver } = setup()
    attachments.add([photo])
    const first = attachments.send(() => 'look', deliver('sent'))
    expect(await attachments.send(() => 'look', deliver('sent'))).toEqual({ sent: false, reason: 'busy' })
    await uploads[0]!.reply(200, done('/p/a.jpg'))
    await first
    expect(delivered.length).toBe(1)
  })

  test('a failed message keeps the files, and the path is not added twice', async () => {
    const { attachments, uploads, delivered, deliver } = setup()
    attachments.add([photo])
    await uploads[0]!.reply(200, done('/p/a.jpg'))
    await attachments.send(() => 'look', deliver('failed'))
    expect(attachments.list().length).toBe(1)
    await attachments.send(() => delivered[0]!, deliver('sent'))
    expect(delivered[1]).toBe('look /p/a.jpg')
  })

  test('a command that takes no file goes out at once and leaves the files for the next message', async () => {
    const { attachments, uploads, discarded, delivered, deliver } = setup()
    attachments.add([photo])
    await attachments.send(() => '/context ', deliver('sent'))
    expect(delivered).toEqual(['/context'])
    await uploads[0]!.reply(200, done('/p/a.jpg'))
    expect(discarded).toEqual([])
    await attachments.send(() => 'look', deliver('sent'))
    await attachments.send(() => '/review', deliver('sent'))
    expect(delivered).toEqual(['/context', 'look /p/a.jpg', '/review'])
  })

  test('a text that became a built-in command while it waited leaves the files too', async () => {
    const { attachments, uploads, delivered, deliver } = setup()
    attachments.add([photo])
    let text = 'look'
    const sent = attachments.send(() => text, deliver('sent'))
    await tick()
    text = '/clear'
    await uploads[0]!.reply(200, done('/p/a.jpg'))
    expect(await sent).toMatchObject({ sent: true })
    expect(delivered).toEqual(['/clear'])
    expect(attachments.list().length).toBe(1)
  })

  test('a command of your own takes the files along', async () => {
    const { attachments, uploads, delivered, deliver } = setup()
    attachments.add([photo])
    await uploads[0]!.reply(200, done('/p/a.jpg'))
    await attachments.send(() => '/review', deliver('sent'))
    expect(delivered).toEqual(['/review /p/a.jpg'])
    expect(attachments.list()).toEqual([])
  })

  test('files alone can be sent, nothing at all cannot', async () => {
    const { attachments, uploads, delivered, deliver } = setup()
    expect(await attachments.send(() => '  ', deliver('sent'))).toEqual({ sent: false, reason: 'empty' })
    attachments.add([photo])
    await uploads[0]!.reply(200, done('/p/a.jpg'))
    await attachments.send(() => '', deliver('sent'))
    expect(delivered).toEqual(['/p/a.jpg'])
  })

  test('without a server the file waits as failed', () => {
    const { attachments, uploads } = setup(false)
    attachments.add([photo])
    expect(uploads.length).toBe(0)
    expect(attachments.list()[0]).toMatchObject({ state: 'failed', canRetry: true })
  })
})
