import { createNavigationContainerRef } from '@react-navigation/core'
import { Platform } from 'nitro-ui-core'
import { afterEach, describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { createElement } from 'react'
import { createApi, type Api } from '../../src/core/api'
import { pictureSize } from '../../src/core/pictures'
import { ports } from '../../src/platform/ports'
import { viewer } from '../../src/platform/viewer'

const api: Api = createApi(ports, { url: 'http://127.0.0.1:8799', token: 'fixture-token-'.padEnd(43, '0') })
const VIDEO = api.fileUrl('_downloads', 'spring-teaser.mp4')
const picture = (name: string) => ({ path: name, url: api.imageUrl(`/home/demo/Downloads/${name}`) })
const Stack = createStackNavigator<{ Home: undefined; Sheet: undefined }>()
const Empty = () => null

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

  it('shows pictures with and without a link and a caption', async () => {
    const described = { ...picture('spring-cover.png'), link: 'https://example.com/spring-cover', caption: 'The cover for the spring campaign' }
    viewer.pictures([described, picture('spring-poster.jpg')], api.headers(), 0)
    await new Promise((done) => setTimeout(done, 1500))
    viewer.close()
    await new Promise((done) => setTimeout(done, 700))
    viewer.pictures([described, picture('spring-poster.jpg')], api.headers(), 1)
    await new Promise((done) => setTimeout(done, 1500))
  })

  it('copies a picture without opening it and fails for a missing one', async () => {
    await viewer.copyPicture(picture('spring-cover.png').url, api.headers(), 'spring-cover.png')
    let failed = 0
    await viewer.copyPicture(picture('gone.png').url, api.headers(), 'gone.png').catch(() => {
      failed += 1
    })
    await viewer.sharePicture(picture('gone.png').url, api.headers(), 'gone.png').catch(() => {
      failed += 1
    })
    expect(failed).toBe(2)
  })

  it('shares a picture while a sheet is closing', async () => {
    if (Platform.OS !== 'ios') return
    const navigation = createNavigationContainerRef<{ Home: undefined; Sheet: undefined }>()
    const screens = createElement(
      Stack.Navigator,
      null,
      createElement(Stack.Screen, { name: 'Home', component: Empty }),
      createElement(Stack.Screen, { name: 'Sheet', component: Empty, options: { presentation: 'modal' } }),
    )
    await render(createElement(NavigationContainer, { ref: navigation, children: screens }))
    await waitFor(() => expect(navigation.isReady()).toBe(true))
    navigation.navigate('Sheet')
    await new Promise((done) => setTimeout(done, 1000))
    navigation.goBack()
    const shared = viewer.sharePicture(picture('spring-cover.png').url, api.headers(), 'spring-cover.png')
    await new Promise((done) => setTimeout(done, 3000))
    viewer.close()
    await shared
  }, 15000)

  it('plays a video and closes', async () => {
    viewer.video(VIDEO, api.headers(), 'spring-teaser.mp4')
    await new Promise((done) => setTimeout(done, 1500))
  })
})
