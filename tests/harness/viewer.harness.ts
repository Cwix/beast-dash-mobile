import { afterEach, describe, expect, it } from 'nitro-ui-harness'
import { createApi, type Api } from '../../src/core/api'
import { pictureSize } from '../../src/core/pictures'
import { ports } from '../../src/platform/ports'
import { viewer } from '../../src/platform/viewer'

const api: Api = createApi(ports, { url: 'http://127.0.0.1:8799', token: 'fixture-token-'.padEnd(43, '0') })
const VIDEO = api.fileUrl('_downloads', 'spring-teaser.mp4')
const picture = (name: string) => ({ path: name, url: api.imageUrl(`/home/demo/Downloads/${name}`) })

describe('BDViewer', () => {
  afterEach(async () => {
    viewer.close()
    await new Promise((done) => setTimeout(done, 700))
  })

  it('makes the first picture of a video and tells its length', async () => {
    const { image, seconds } = await viewer.poster(VIDEO, api.headers(), 320)
    expect(Math.round(seconds)).toBe(8)
    expect(pictureSize(image)).toEqual({ width: 320, height: 180 })
  })

  it('has no first picture for a file that is not a video', async () => {
    let failed = false
    await viewer.poster(picture('spring-cover.png').url, api.headers(), 320).catch(() => {
      failed = true
    })
    expect(failed).toBe(true)
  })

  it('keeps the token from the address a video file points to', async () => {
    await fetch('http://127.0.0.1:8799/_leaks')
    const url = api.fileUrl('_downloads', 'reference.mov')
    await viewer.poster(url, api.headers(), 320).catch(() => {})
    viewer.video(url, api.headers(), 'reference.mov')
    await new Promise((done) => setTimeout(done, 1000))
    const { leaks } = (await (await fetch('http://127.0.0.1:8799/_leaks')).json()) as { leaks: boolean[] }
    expect(leaks).not.toContain(true)
  })

  it('shows pictures next to a missing one and closes', async () => {
    viewer.pictures(['spring-cover.png', 'gone.png', 'spring-poster.jpg'].map(picture), api.headers(), 1)
    await new Promise((done) => setTimeout(done, 1500))
  })

  it('plays a video and closes', async () => {
    viewer.video(VIDEO, api.headers(), 'spring-teaser.mp4')
    await new Promise((done) => setTimeout(done, 1500))
  })
})
