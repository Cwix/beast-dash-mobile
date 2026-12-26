import { createRef } from 'react'
import { RichText, type RichTextProps, type RichTextRun } from 'app-bdtext'
import { describe, expect, it, render } from 'nitro-ui-harness'
import { View, type ViewRef } from 'nitro-ui-renderer'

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
