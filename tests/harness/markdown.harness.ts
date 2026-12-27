import { describe, expect, it } from 'nitro-ui-harness'
import { blocksOf } from '../../src/core/markdown'

const SIZE = 200 * 1024
const parts: Record<string, (i: number) => string> = {
  'with styles': (i) => `Some **bold** text with \`code ${i}\` and /tmp/a/b${i}.ts and more_words_${i}. `,
  'without a space': () => 'abcdefgh_',
}

describe('a 200 KB paragraph', () => {
  for (const [name, part] of Object.entries(parts)) {
    it(`${name} is read without a freeze`, () => {
      let text = ''
      for (let i = 0; text.length < SIZE; i++) text += part(i)
      const start = performance.now()
      const blocks = blocksOf(text)
      const took = performance.now() - start
      console.log(`${name}: ${took.toFixed(0)} ms`)
      expect(blocks.length).toBeGreaterThan(40)
      expect(took).toBeLessThan(1000)
    })
  }
})
