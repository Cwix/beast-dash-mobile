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

  it('shows pictures next to a missing one and closes', async () => {
    viewer.pictures(['spring-cover.png', 'gone.png', 'spring-poster.jpg'].map(picture), api.headers(), 1)
    await new Promise((done) => setTimeout(done, 1500))
  })

  it('plays a video and closes', async () => {
    viewer.video(VIDEO, api.headers(), 'spring-teaser.mp4')
    await new Promise((done) => setTimeout(done, 1500))
  })
})
