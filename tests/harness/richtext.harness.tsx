import { createRef } from 'react'
import { RichText, type RichTextIcon, type RichTextProps, type RichTextRef, type RichTextRun } from 'app-bdtext'
import { describe, expect, it, render } from 'nitro-ui-harness'
import { View, type ViewRef } from 'nitro-ui-renderer'
import { ImageFactory } from 'nitro-ui-renderer/hybrids'

const body = { size: 16, lineHeight: 24, color: '#f2f3f5' }

const words = (code: Partial<RichTextRun>): RichTextRun[] =>
  [0, 1, 2].flatMap(line => [
    { text: `${line ? '\n' : ''}Run ` },
    { text: 'bun gjpq', ...code },
    { text: ' again' },
  ])

const heightOf = async (runs: RichTextRun[], props: Omit<RichTextProps, 'runs'>) => {
  const ref = createRef<ViewRef>()
  const { unmount } = await render(
    <View layout={{ alignItems: 'flex-start' }}>
      <View ref={ref}><RichText runs={runs} {...props} /></View>
    </View>,
  )
  const { height } = ref.current!.getFrame()
  await unmount()
  return height
}

describe('code in a paragraph', () => {
  const styles: Record<string, Partial<RichTextRun>> = {
    code: { code: true },
    'bold code': { code: true, bold: true },
    'italic code': { code: true, italic: true },
    'linked code': { code: true, link: 'https://example.com' },
  }
  for (const [name, style] of Object.entries(styles)) {
    for (const codeSize of [undefined, 14, 16, 20]) {
      it(`${name} of size ${codeSize ?? 'default'} keeps the line height`, async () => {
        const one = await heightOf([{ text: 'Run' }], body)
        const plain = await heightOf(words({}), body)
        const coded = await heightOf(words(style), { ...body, codeSize, codeColor: '#e6b673', linkColor: '#8ab4ff' })
        expect(one).toBeCloseTo(24, 0)
        expect(plain).toBeCloseTo(one * 3, 1)
        expect(coded).toBe(plain)
      })
    }
  }

  it('a line of code alone is as high as a line of text', async () => {
    const plain = await heightOf([{ text: 'Run' }], body)
    expect(await heightOf([{ text: 'Run', code: true }], { ...body, codeSize: 14 })).toBe(plain)
  })
})

describe('an icon before a link', () => {
  const image = ImageFactory.createBlankImage(64, 64, false, { r: 0, g: 1, b: 0 })
  const LINK = 'https://example.com'
  const linked = (icon: RichTextIcon | undefined, text = 'example', before = 'See '): RichTextRun[] => [{ text: before }, { text, link: LINK, icon }, { text: ' now' }]

  const shown = async (runs: RichTextRun[], props: Omit<RichTextProps, 'runs'>, width?: number) => {
    const box = createRef<ViewRef>()
    const text = createRef<RichTextRef>()
    const { unmount } = await render(
      <View layout={{ alignItems: 'flex-start' }}>
        <View ref={box} layout={{ width }}><RichText ref={text} runs={runs} {...props} /></View>
      </View>,
    )
    return { frame: box.current!.getFrame(), linkAt: (x: number, y: number) => text.current!.linkAt(x, y), unmount }
  }

  for (const size of [13, 16, 28, 40]) {
    it(`takes the same room before and after it arrives, at size ${size}`, async () => {
      const props = { size, lineHeight: Math.round(size * 1.5), color: '#f2f3f5' }
      const none = await shown(linked(undefined), props)
      await none.unmount()
      const late = await shown(linked({}), props)
      await late.unmount()
      const there = await shown(linked({ image }), props)
      await there.unmount()
      const tinted = await shown(linked({ image, color: 0x86bbffff }), props)
      await tinted.unmount()
      expect(there.frame).toEqual(late.frame)
      expect(tinted.frame).toEqual(late.frame)
      expect(late.frame.height).toBe(none.frame.height)
      expect(late.frame.width - none.frame.width).toBeGreaterThan(size * 0.9)
      expect(late.frame.width - none.frame.width).toBeLessThan(size * 1.6)
    })
  }

  it('is part of the link under the finger, and the text around it is not', async () => {
    const lead = await shown([{ text: 'See ' }], body)
    const start = lead.frame.width
    await lead.unmount()
    const { frame, linkAt, unmount } = await shown(linked({ image }), body)
    expect(linkAt(start + 8, frame.height / 2)).toBe(LINK)
    expect(linkAt(start + 40, frame.height / 2)).toBe(LINK)
    expect(linkAt(4, frame.height / 2)).toBeUndefined()
    expect(linkAt(frame.width - 4, frame.height / 2)).toBeUndefined()
    expect(linkAt(start + 8, frame.height + 40)).toBeUndefined()
    await unmount()
  })

  it('goes to the next line with its first word', async () => {
    const lead = await shown([{ text: 'See the page ' }], body)
    const room = lead.frame.width + 24
    await lead.unmount()
    const { frame, linkAt, unmount } = await shown(linked({ image }, 'example', 'See the page '), body, room)
    expect(frame.height).toBeCloseTo(48, 0)
    expect(linkAt(8, 36)).toBe(LINK)
    expect(linkAt(room - 10, 12)).toBeUndefined()
    await unmount()
  })
})
