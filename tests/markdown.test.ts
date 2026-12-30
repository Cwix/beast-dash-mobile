import { describe, expect, test } from 'bun:test'
import type { Block, Run } from '../src/core/contract'
import { blocksOf, isWebLink, shownRuns, stillTyped, tilesIn } from '../src/core/markdown'

const text = (runs: Run[]) => runs.map(r => r.text).join('')
const kinds = (blocks: Block[]) => blocks.map(b => b.kind)
const only = <K extends Block['kind']>(source: string, kind: K) => blocksOf(source).filter(b => b.kind === kind) as Extract<Block, { kind: K }>[]
const runs = (source: string) => only(source, 'para').flatMap(b => b.runs)

describe('blocksOf', () => {
  test('gives nothing for empty text', () => {
    expect(blocksOf('')).toEqual([])
    expect(blocksOf('\n\n  \n')).toEqual([])
  })

  test('splits the block kinds', () => {
    const source = '# Title\n\nOne.\n\n- a\n- b\n\n> quoted\n\n```ts\nconst a = 1\n```\n\n| x | y |\n|---|--:|\n| 1 | 2 |\n\n---\n\nTwo.'
    expect(kinds(blocksOf(source))).toEqual(['heading', 'para', 'list', 'list', 'quote', 'code', 'table', 'divider', 'para'])
    expect(only(source, 'code')[0]).toEqual({ kind: 'code', lang: 'ts', text: 'const a = 1' })
    expect(only(source, 'table')[0]).toEqual({ kind: 'table', align: [null, 'right'], head: [[{ text: 'x' }], [{ text: 'y' }]], rows: [[[{ text: '1' }], [{ text: '2' }]]] })
  })

  test('styles runs', () => {
    expect(runs('a **b** *c* ~~d~~ `e` **`f`**')).toEqual([
      { text: 'a ' },
      { text: 'b', bold: true },
      { text: ' ' },
      { text: 'c', italic: true },
      { text: ' ' },
      { text: 'd', strike: true },
      { text: ' ' },
      { text: 'e', code: true },
      { text: ' ' },
      { text: 'f', bold: true, code: true },
    ])
  })

  test('keeps single line breaks and decodes entities outside code', () => {
    expect(text(runs('one\ntwo &amp; &lt;three&gt; `&amp;`'))).toBe('one\ntwo & <three> &amp;')
  })

  test('shows raw HTML as text', () => {
    expect(text(runs('before <b onclick="x()">bold</b> after'))).toBe('before <b onclick="x()">bold</b> after')
    expect(text(runs('<script>alert(1)</script>'))).toBe('<script>alert(1)</script>')
    expect(text(runs('<img src=x onerror=y>'))).toBe('<img src=x onerror=y>')
  })

  test('links only http and https', () => {
    const links = (source: string) => runs(source).filter(r => r.link).map(r => r.link)
    expect(links('[a](https://example.com/x) http://example.org.')).toEqual(['https://example.com/x', 'http://example.org'])
    for (const bad of ['[a](javascript:alert(1))', '[a](file:///etc/passwd)', '[a](intent://x)', 'mail me@example.com', '[a](src/b.txt)', '<javascript:alert(1)>', 'ftp://example.com/x']) expect(links(bad)).toEqual([])
    expect(text(runs('[label](javascript:alert(1))'))).toBe('label')
    expect(isWebLink('HTTPS://example.com')).toBe(true)
    expect(isWebLink('https://a b')).toBe(false)
  })

  test('leaves nothing of a text out when it must be shown whole', () => {
    const shown = (source: string) => JSON.stringify(blocksOf(source, true))
    for (const [source, hidden] of [
      ['Do it.\n\n[x]: run.sh', '[x]: run.sh'],
      ['[x]: one\n[x]: two', '[x]: two'],
      ['> [x]: quoted', '[x]: quoted'],
      ['- a\n\n  [x]: listed', '[x]: listed'],
      ['[label](javascript:alert(1))', '[label](javascript:alert(1))'],
      ['Read [notes](src/b.txt) first', 'Read [notes](src/b.txt) first'],
      ['[a](https://example.com \'and more\')', "[a](https://example.com 'and more')"],
      ['![alt](https://example.com/a.png)', '![alt](https://example.com/a.png)'],
      ['![alt](/x/a.png)', '![alt]('],
      ['~~~sh and more\nls\n~~~', '~~~sh and more'],
      ['| a |\n|---|\n| 1 | beyond |', 'beyond'],
      ['| a |\n|---|\n| 1 | * |', '| 1 | * |'],
    ] as const) {
      expect(shown(source)).toContain(hidden)
      expect(JSON.stringify(blocksOf(source))).not.toContain(hidden)
    }
    expect(blocksOf('![alt](/x/a.png)', true).map(b => b.kind)).toEqual(['para', 'image'])
  })

  test('draws the usual marks the same when a text must be shown whole', () => {
    const source = '# Title\n\nOne **b** `c`.\n\n- a\n- [ ] b\n\n> quoted\n\n```ts\nconst a = 1\n```\n\n| x | y |\n|:--|--:|\n| 1 \\| 2 | **3** |\n\n---\n\nTwo.'
    expect(blocksOf(source, true)).toEqual(blocksOf(source))
    expect(blocksOf('[web](https://github.com/a/b/pull/3) /x/a.md', true)).toEqual([
      { kind: 'para', runs: [{ text: 'web', link: 'https://github.com/a/b/pull/3' }, { text: ' ' }, { text: '/x/a.md', link: '/x/a.md' }] },
    ])
  })

  test('gives a link its short name and icon and keeps what was written', () => {
    expect(runs('See https://github.com/a/b/pull/3 and `/x/y/a.ts:7`')).toEqual([
      { text: 'See ' },
      { text: 'b#3', raw: 'https://github.com/a/b/pull/3', link: 'https://github.com/a/b/pull/3', icon: 'github', pull: 'a/b#3' },
      { text: ' and ' },
      { text: 'a.ts:7', raw: '/x/y/a.ts:7', link: '/x/y/a.ts:7', icon: 'file', code: true },
    ])
    expect(runs('[the **docs** page](https://docs.npmjs.com)')).toEqual([
      { text: 'the ', link: 'https://docs.npmjs.com', icon: 'site', host: 'npmjs.com' },
      { text: 'docs', bold: true, link: 'https://docs.npmjs.com' },
      { text: ' page', link: 'https://docs.npmjs.com' },
    ])
    expect(runs('[web](https://example.com)')).toEqual([{ text: 'web', link: 'https://example.com', icon: 'globe' }])
    expect(runs('[a](/x/a.png) [b](/x/b.mp4)').map(r => r.icon)).toEqual(['photo', undefined, 'play'])
  })

  test('shows a file that cannot be opened as it was written', () => {
    const written = runs('see `/x/y/a.ts:7` or [notes](/x/n.md) or [web](https://example.com)')
    expect(shownRuns(written, () => false).filter(r => r.text.length > 4)).toEqual([
      { text: '/x/y/a.ts:7', code: true },
      { text: 'notes' },
    ])
    expect(shownRuns(written, () => false).at(-1)).toMatchObject({ text: 'web', link: 'https://example.com', icon: 'globe' })
    expect(shownRuns(written, () => true)[1]).toEqual({ text: 'a.ts:7', raw: '/x/y/a.ts:7', link: '/x/y/a.ts:7', icon: 'file' })
  })

  test('marks only the last link of a text as still typed', () => {
    const typing = (source: string) => (stillTyped(only(source, 'para')[0]!) as Extract<Block, { kind: 'para' }>).runs.filter(r => r.typing).map(r => r.link)
    expect(typing('https://a.com and https://b.co')).toEqual(['https://b.co'])
    expect(typing('https://a.com and more')).toEqual([])
  })

  test('links file paths written as a label, as code or bare', () => {
    const links = (source: string) => runs(source).filter(r => r.link).map(r => [r.raw ?? r.text, r.link])
    expect(links('[notes](~/x/notes.md) and [log](/var/a.log:12)')).toEqual([['notes', '~/x/notes.md'], ['log', '/var/a.log:12']])
    expect(links('[n](<~/x/moje bilješke.md:3>)')).toEqual([['n', '~/x/moje bilješke.md:3']])
    expect(links('see `~/x/a b/čeg.ts:12` now')).toEqual([['~/x/a b/čeg.ts:12', '~/x/a b/čeg.ts:12']])
    expect(links('`cat /x/a.ts /x/b.ts` `/x/run.sh --out a.json` `ls /tmp` `src/a.ts`')).toEqual([])
    expect(runs('open /x/y/a.ts:7, then (~/b/c.md). Or "/d/e.json"!').map(({ raw, icon, ...run }) => ({ ...run, text: raw ?? run.text }))).toEqual([
      { text: 'open ' },
      { text: '/x/y/a.ts:7', link: '/x/y/a.ts:7' },
      { text: ', then (' },
      { text: '~/b/c.md', link: '~/b/c.md' },
      { text: '). Or "' },
      { text: '/d/e.json', link: '/d/e.json' },
      { text: '"!' },
    ])
    expect(links('/x/a(1).txt and (/x/b.txt).')).toEqual([['/x/a(1).txt', '/x/a(1).txt'], ['/x/b.txt', '/x/b.txt']])
    expect(links('src/a.ts a:/x/b.ts #/x/c.ts /x/noext /x/.env https://example.com/d.js [w](https://e.com/x/f.ts)').map(([, link]) => link)).toEqual(['https://example.com/d.js', 'https://e.com/x/f.ts'])
    expect(links('**bold /x/a.ts**')).toEqual([['/x/a.ts', '/x/a.ts']])
  })

  test('links a file path in a heading, a list item, a quote and a table cell', () => {
    const [heading, item, quote, table] = blocksOf('# /x/a.md\n\n- see `/x/b.md`\n\n> /x/c.md\n\n| f |\n|---|\n| /x/d.md |') as any[]
    expect(heading.runs[0].link).toBe('/x/a.md')
    expect(item.items[0].runs[1].link).toBe('/x/b.md')
    expect(quote.blocks[0].runs[0].link).toBe('/x/c.md')
    expect(table.rows[0][0]).toEqual([{ text: 'd.md', raw: '/x/d.md', link: '/x/d.md', icon: 'file' }])
  })

  test('shows a picture whose path became a link once', () => {
    const source = 'See /tmp/a.png and `/tmp/a.png`, then [it](/tmp/a.png) and /tmp/a.png:3.\n\n- /tmp/a.png'
    expect(only(source, 'image')).toEqual([{ kind: 'image', src: '/tmp/a.png', alt: 'a.png' }])
  })

  test('shows the picture of a labelled link to one', () => {
    expect(only('Look at [the cover](~/Downloads/cover.png).', 'image')).toEqual([{ kind: 'image', src: '~/Downloads/cover.png', alt: 'cover.png' }])
  })

  test('keeps a long line of paths whole across paragraphs', () => {
    const chunks = only('/x/abc.ts '.repeat(1000), 'para')
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.flatMap(b => b.runs).filter(r => r.link).every(r => r.link === '/x/abc.ts')).toBe(true)
  })

  test('makes images from picture paths, once per message', () => {
    const source = '![shot](/tmp/a.png)\n\nSee /tmp/a.png and `~/b.jpg`.\n\nAgain ~/b.jpg, not https://example.com/c.png or src/d.png.'
    expect(only(source, 'image')).toEqual([
      { kind: 'image', src: '/tmp/a.png', alt: 'shot' },
      { kind: 'image', src: '~/b.jpg', alt: 'b.jpg' },
    ])
  })

  test('shows a picture once when its path is written from ~ and in full', () => {
    const source = '![shot](~/x/a.png)\n\nSaved as /home/demo/x/a.png.'
    const tiles = (shown?: Set<string>) => blocksOf(source, false, shown).flatMap(tilesIn).map(b => b.src)
    expect(tiles()).toEqual(['~/x/a.png'])
    expect(tiles(new Set())).toEqual(['~/x/a.png'])
    expect(blocksOf('![a](~/x/a.png)\n\n![a](/home/demo/x/a.png)', false, new Set()).flatMap(tilesIn)).toHaveLength(1)
  })

  test('shows a video the same way as a picture', () => {
    expect(only('The recording is ~/Downloads/demo.mp4 and [the raw one](/tmp/raw.mov).', 'image')).toEqual([
      { kind: 'image', src: '~/Downloads/demo.mp4', alt: 'demo.mp4', rest: [{ kind: 'image', src: '/tmp/raw.mov', alt: 'raw.mov' }] },
    ])
  })

  test('does not load a remote image by itself', () => {
    const source = '![logo](https://example.com/logo.png)'
    expect(only(source, 'image')).toEqual([])
    expect(runs(source)).toEqual([{ text: 'logo', link: 'https://example.com/logo.png', icon: 'globe' }])
  })

  test('gives each list item its own block with depth, number and check', () => {
    const items = only('3. a\n4. b\n   - [x] c\n   - [ ] d', 'list').map(b => b.items[0]!)
    expect(items.map(i => [i.marker, i.depth, i.checked, text(i.runs)])).toEqual([
      ['3.', 0, null, 'a'],
      ['4.', 0, null, 'b'],
      ['•', 1, true, 'c'],
      ['•', 1, false, 'd'],
    ])
  })

  test('indents what is inside a list item', () => {
    const blocks = blocksOf('- a\n\n  ```sh\n  ls\n  ```\n\n  more')
    expect(kinds(blocks)).toEqual(['list', 'code', 'para'])
    expect(blocks.slice(1).map(b => ('depth' in b ? b.depth : 0))).toEqual([1, 1])
  })

  test('keeps blocks inside a quote', () => {
    const quotes = only('> a\n>\n> - b\n>\n> > c', 'quote')
    expect(quotes.map(q => [q.blocks[0]!.kind, q.depth ?? 0])).toEqual([['para', 0], ['list', 0], ['para', 1]])
  })

  test('takes an unfinished fence as code', () => {
    expect(blocksOf('a\n\n```ts\nconst a = 1\n\nconst b')).toEqual([
      { kind: 'para', runs: [{ text: 'a' }] },
      { kind: 'code', lang: 'ts', text: 'const a = 1\n\nconst b' },
    ])
    expect(kinds(blocksOf('```'))).toEqual(['code'])
  })

  test('does not cut inside a fence at a blank line', () => {
    const blocks = blocksOf('````md\ntext\n\n```\nstill\n\ncode\n````\n\nafter')
    expect(kinds(blocks)).toEqual(['code', 'para'])
  })

  test('accepts every prefix of a table and a fence', () => {
    const source = 'Intro\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nx\n```\n\n![p](/a.png)'
    for (let i = 0; i <= source.length; i++) expect(() => blocksOf(source.slice(0, i))).not.toThrow()
    expect(kinds(blocksOf('| a | b |'))).toEqual(['para'])
    expect(kinds(blocksOf('| a | b |\n|---|---|'))).toEqual(['table'])
  })

  test('keeps a list whole across a blank line', () => {
    expect(only('1. a\n\n2. b', 'list').map(b => b.items[0]!.marker)).toEqual(['1.', '2.'])
  })

  test('splits a very long paragraph without losing text', () => {
    const source = 'word '.repeat(3000).trim()
    const parts = only(source, 'para')
    expect(parts.length).toBe(4)
    expect(parts.every(p => text(p.runs).length <= 4000)).toBe(true)
    expect(parts.map(p => text(p.runs)).join(' ')).toBe(source)
  })

  test('keeps the styles of a very long paragraph', () => {
    const part = (i: number) => `Some **bold words ${i}** and \`code ${i}\` in [link ${i}](https://example.com/${i}) here. `
    const source = Array.from({ length: 400 }, (_, i) => part(i)).join('').trim()
    const all = only(source, 'para').flatMap(b => b.runs)
    expect(all.filter(r => r.bold).map(r => r.text).join(' ')).toBe(Array.from({ length: 400 }, (_, i) => `bold words ${i}`).join(' '))
    expect(all.filter(r => r.code).map(r => r.text).join(' ')).toBe(Array.from({ length: 400 }, (_, i) => `code ${i}`).join(' '))
    expect(all.filter(r => r.link).map(r => r.text).join(' ')).toBe(Array.from({ length: 400 }, (_, i) => `link ${i}`).join(' '))
  })

  test('keeps all text of a long paragraph with a mark that never closes', () => {
    for (const mark of ['**', '`', '[']) {
      const source = `${mark}${'word '.repeat(4000)}`.trim()
      expect(only(source, 'para').map(p => text(p.runs)).join(' ')).toBe(source)
    }
    const solid = 'abc_defg'.repeat(4000)
    expect(only(solid, 'para').map(p => text(p.runs)).join('')).toBe(solid)
  })

  test('keeps a code block that has a long line of stars', () => {
    const banner = '*'.repeat(80)
    expect(blocksOf(`\`\`\`c\n/${banner}\nint a;\n\`\`\``)).toEqual([{ kind: 'code', lang: 'c', text: `/${banner}\nint a;` }])
    expect(blocksOf(`\`\`\`c\n/${banner}`)).toEqual([{ kind: 'code', lang: 'c', text: `/${banner}` }])
  })

  const message = (source: string) => blocksOf(source, false, new Set())
  const picture = (src: string, alt = src.split('/').pop()!) => ({ kind: 'image' as const, src, alt })

  test('makes one tile of every way of writing a picture', () => {
    for (const written of ['![a.png](/tmp/a.png)', '[a.png](/tmp/a.png)', '/tmp/a.png', '`/tmp/a.png`', '- /tmp/a.png.']) expect(message(written)).toEqual([picture('/tmp/a.png')])
    expect(message('/tmp/a b.png')).not.toContainEqual(picture('/tmp/a b.png'))
    expect(message('![x](</tmp/a b.png>)')).toEqual([picture('/tmp/a b.png', 'x')])
  })

  test('groups pictures with only white space between them', () => {
    expect(message('/tmp/a.png\n\n![After](/tmp/b.png)\n/tmp/c.mp4')).toEqual([{ ...picture('/tmp/a.png'), rest: [picture('/tmp/b.png', 'After'), picture('/tmp/c.mp4')] }])
    expect(kinds(message('/tmp/a.png\n\nand\n\n/tmp/b.png'))).toEqual(['image', 'para', 'image'])
    expect(message('> /tmp/a.png\n> /tmp/b.png')).toEqual([{ kind: 'quote', blocks: [{ ...picture('/tmp/a.png'), rest: [picture('/tmp/b.png')] }] }])
  })

  test('gives the same picture twice in one message one tile', () => {
    expect(message('![x](/tmp/a.png)\n/tmp/a.png')).toEqual([picture('/tmp/a.png', 'x')])
    expect(kinds(message('See /tmp/a.png here.\n\n![x](/tmp/a.png)\n\n> /tmp/a.png'))).toEqual(['para', 'image'])
    expect(kinds(message('> /tmp/a.png\n\nSee /tmp/a.png here.'))).toEqual(['quote', 'para'])
    const shown = new Set<string>()
    blocksOf('See /tmp/a.png here.', false, shown)
    expect(blocksOf('/tmp/a.png\n\nDone.', false, shown)).toEqual([{ kind: 'para', runs: [{ text: 'Done.' }] }])
  })

  test('shows the tile of a picture in a sentence or a table after it', () => {
    expect(kinds(message('See /tmp/a.png now.'))).toEqual(['para', 'image'])
    const [table, tile] = message('| Name | Picture |\n|---|---|\n| one | ![cover](/tmp/a.png) |') as [Extract<Block, { kind: 'table' }>, Block]
    expect(table.rows[0]![1]).toMatchObject([{ text: 'cover', link: '/tmp/a.png' }])
    expect(tile).toEqual(picture('/tmp/a.png'))
  })

  test('does not load half a picture path or a picture of another website', () => {
    expect(kinds(message('Here is the chart:\n/tmp/chart.pn'))).toEqual(['para'])
    expect(kinds(message('![logo](https://example.com/logo.png)'))).toEqual(['para'])
  })

  test('leaves a text that is shown whole as it is written', () => {
    expect(blocksOf('/tmp/a.png\n/tmp/a.png', true, new Set())).toEqual(blocksOf('/tmp/a.png\n/tmp/a.png', true))
  })

  test('parses a 200 KB message into many blocks', () => {
    const part = (i: number) => `## Step ${i}\n\nSome **bold** text with \`code ${i}\` and https://example.com/${i}.\n\n- one\n- two\n\n\`\`\`ts\nconst v${i} = ${i}\n\`\`\`\n\n| a | b |\n|---|---|\n| ${i} | x |\n\n`
    let source = ''
    for (let i = 0; source.length < 200 * 1024; i++) source += part(i)
    const start = performance.now()
    const blocks = blocksOf(source)
    const first = performance.now() - start
    const again = performance.now()
    blocksOf(`${source}\n\nThe end grows.`)
    const grown = performance.now() - again
    console.log(`200 KB: ${blocks.length} blocks, first parse ${first.toFixed(1)} ms, after growth ${grown.toFixed(1)} ms`)
    expect(blocks.length).toBeGreaterThan(1000)
    expect(first).toBeLessThan(1000)
    expect(grown).toBeLessThan(200)
  })
})

test('an address or a link text cannot pass for another site', () => {
  const run = (source: string) => {
    const [first] = blocksOf(source) as Extract<Block, { kind: 'para' }>[]
    return first!.runs[0]!
  }
  for (const source of ['https://github.com\\@evil.tld/acme', '[PR 12](https://github.com\\\\@evil.tld/acme)', 'https://user:pass@github.com\\@evil.tld/x']) {
    expect(run(source).link).toBeUndefined()
    expect(run(source).icon).toBeUndefined()
  }
  expect(run('https://github.com%5C@evil.tld/x')).toMatchObject({ text: 'evil.tld/x', icon: 'globe' })
  expect(run('[github.com/acme/shop/pull/1](https://evil.tld/x)')).toMatchObject({ text: 'evil.tld/x', icon: 'globe' })
  expect(run('[\u200bhttps://github.com/a](https://evil.tld/x)')).toMatchObject({ text: 'evil.tld/x', icon: 'globe' })
  expect(run('[the fix](https://github.com/acme/shop/pull/1)')).toMatchObject({ text: 'the fix', icon: 'github' })
})

test('a plan that waits for approval shows where a link with a false name leads', () => {
  const shown = (source: string) => (blocksOf(source, true)[0] as Extract<Block, { kind: 'para' }>).runs.map(r => r.text).join('')
  expect(shown('[https://github.com/login](https://evil.tld/x)')).toBe('[https://github.com/login](https://evil.tld/x)')
  expect(shown('[github.com/login](https://evil.tld/x)')).toContain('evil.tld')
  expect(shown('[the fix](https://github.com/acme/shop/pull/1)')).toBe('the fix')
})
