import { expect, test } from 'bun:test'
import { dirname, resolve, sep } from 'node:path'

const root = resolve(import.meta.dir, '..')
const core = resolve(root, 'src/core')
const specifier = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g

test('src/core imports nothing outside itself except marked', async () => {
  const outside: string[] = []
  for (const file of new Bun.Glob('src/core/**/*.{ts,tsx}').scanSync({ cwd: root })) {
    const source = await Bun.file(resolve(root, file)).text()
    for (const match of source.matchAll(specifier)) {
      const name = match[1]!
      const inside = name.startsWith('.') && resolve(root, dirname(file), name).startsWith(core + sep)
      if (!inside && name !== 'marked') outside.push(`${file}: ${name}`)
    }
  }
  expect(outside).toEqual([])
})
