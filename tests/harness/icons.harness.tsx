import { BDMedia } from 'app-bdmedia'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { View } from 'nitro-ui-renderer'
import { ImageFactory, type Image } from 'nitro-ui-renderer/hybrids'
import type { Project } from '../../src/core/contract'
import { createIcons, ICON_BYTES, ICON_SIZE } from '../../src/core/icons'
import { iconRenderer } from '../../src/platform/icons'
import { Avatar, IconsContext } from '../../src/ui/kit'
import { color, space } from '../../src/ui/theme'

const HOLD = 20000
const media = new BDMedia()
const renderer = iconRenderer()

const svgOf = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}</svg>`
const clipped = svgOf('<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient><clipPath id="c"><circle cx="256" cy="256" r="256"/></clipPath></defs><style>.fill{fill:url(#g)}</style><g clip-path="url(#c)"><rect class="fill" width="512" height="512"/></g>')
const solid = (fill: string) => svgOf(`<rect width="512" height="512" fill="${fill}"/>`)

const bytesOf = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0)).buffer

const pixelsOf = async (png: ArrayBuffer) => {
  const image = ImageFactory.loadFromEncodedImageData(png)
  const { buffer, pixelFormat } = await image.toRawPixelDataAsync()
  const bytes = new Uint8Array(buffer)
  return {
    size: [image.width, image.height],
    at(x: number, y: number) {
      const pixel = bytes.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)
      const [r, g, b, a] = [...'RGBA'].map((channel) => pixel[pixelFormat.indexOf(channel)]!)
      return { r: r!, g: g!, b: b!, a: a! }
    },
  }
}

const widePng = async () => {
  const image = ImageFactory.createBlankImage(1024, 512, false, { r: 0, g: 1, b: 0 })
  return image.toEncodedImageData('png', 100).buffer
}

describe('icons', () => {
  it('turns a wide png into a square with clear bands', async () => {
    const icon = await pixelsOf(await media.renderIcon(await widePng(), false, ICON_SIZE))
    expect(icon.size).toEqual([ICON_SIZE, ICON_SIZE])
    expect(icon.at(54, 54).g).toBeGreaterThan(240)
    expect(icon.at(54, 54).a).toBe(255)
    expect(icon.at(54, 5).a).toBe(0)
    expect(icon.at(54, 102).a).toBe(0)
  })

  it('draws an svg with a gradient, a style and a clip path', async () => {
    const icon = await pixelsOf(await media.renderIcon(bytesOf(clipped), true, ICON_SIZE))
    expect(icon.size).toEqual([ICON_SIZE, ICON_SIZE])
    expect(icon.at(2, 2).a).toBe(0)
    expect(icon.at(12, 54).r).toBeGreaterThan(150)
    expect(icon.at(12, 54).b).toBeLessThan(100)
    expect(icon.at(96, 54).b).toBeGreaterThan(150)
    expect(icon.at(96, 54).r).toBeLessThan(100)
  }, 15000)

  it('gives each svg its own picture when they come one after another', async () => {
    const colors = ['#ff0000', '#0000ff', '#00ff00']
    const icons = await Promise.all(colors.map((fill) => media.renderIcon(bytesOf(solid(fill)), true, ICON_SIZE)))
    const centers = await Promise.all(icons.map(async (png) => (await pixelsOf(png)).at(54, 54)))
    expect(centers.map(({ r, g, b }) => [r > 200, g > 200, b > 200])).toEqual([[true, false, false], [false, false, true], [false, true, false]])
  }, 15000)

  it('runs no script of an svg', async () => {
    const icon = await pixelsOf(await media.renderIcon(bytesOf(svgOf('<rect width="512" height="512" fill="#0000ff"/><script>document.querySelector("rect").setAttribute("fill", "#ff0000")</script>')), true, ICON_SIZE))
    expect(icon.at(54, 54).b).toBeGreaterThan(200)
  }, 15000)

  it('rejects broken input and goes on working', async () => {
    const attempt = (bytes: ArrayBuffer, svg: boolean) => media.renderIcon(bytes, svg, ICON_SIZE).then(() => 'drawn', () => 'rejected')
    expect(await attempt(bytesOf('not an image'), false)).toBe('rejected')
    expect(await attempt(new ArrayBuffer(0), false)).toBe('rejected')
    expect(await attempt(new ArrayBuffer(ICON_BYTES + 1), false)).toBe('rejected')
    expect(await attempt(bytesOf('<svg xmlns="http://www.w3.org/2000/svg"><rect'), true)).toBe('rejected')
    expect(await attempt(bytesOf('<svg><rect width="9" height="9"/></svg>'), true)).toBe('rejected')
    expect(await attempt(bytesOf(solid('#ff0000')), true)).toBe('drawn')
  }, 20000)

  it('saves what it drew and shows it on the avatar', async () => {
    const stored = new Map<string, string>()
    const kv = {
      get: (key: string) => stored.get(key) ?? null,
      set: (key: string, value: string) => {
        stored.set(key, value)
      },
      remove: (key: string) => {
        stored.delete(key)
      },
    }
    const projects: Project[] = [
      { id: 'svg', name: 'svg', path: '/svg', framework: 'next', icon: '/api/icon/svg?v=1' },
      { id: 'png', name: 'png', path: '/png', framework: 'expo', icon: '/api/icon/png?v=1' },
      { id: 'none', name: 'none', path: '/none', framework: 'flask', icon: null },
    ]
    const png = await widePng()
    const server = { url: 'http://fixtures', token: '', deviceId: 'harness', name: 'fixtures' }
    const api = () => ({ iconUrl: (icon: string) => icon, headers: () => ({}) })
    const after = () => () => {}
    const http = async ({ url }: { url: string }) => ({
      status: 200,
      headers: { 'content-type': url.includes('svg') ? 'image/svg+xml' : 'image/png' },
      text: async () => '',
      async *stream() {
        yield new Uint8Array(url.includes('svg') ? bytesOf(clipped) : png)
      },
    })
    const first = createIcons<Image>({ kv, after, http }, api, renderer)
    first.sync(server, projects, true)
    await waitFor(() => expect(first.get(projects[0]!.icon)).not.toBeNull(), { timeout: 10000 })
    await waitFor(() => expect(first.get(projects[1]!.icon)).not.toBeNull())

    const again = createIcons<Image>({ kv, after, http }, api, renderer)
    again.sync(server, projects, false)
    await waitFor(() => expect(again.get(projects[0]!.icon)?.width).toBe(ICON_SIZE))
    await render(
      <IconsContext.Provider value={again}>
        <View style={{ background: color.bg }} layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.lg }}>
          {projects.flatMap((project) => [
            <Avatar key={project.id} project={project} size={36} live />,
            <Avatar key={`${project.id}-off`} project={project} size={36} live={false} />,
          ])}
        </View>
      </IconsContext.Provider>,
    )
    await new Promise((resolve) => setTimeout(resolve, HOLD))
  }, 45000)
})
