import { describe, expect, test } from 'bun:test'
import type { HttpRequest } from '../src/core/contract'
import { textsOf } from '../src/core/find'
import { blocksOf } from '../src/core/markdown'
import { MissingShow, showHeight, showLoader } from '../src/core/shows'

const ID = 'abcdefgh12345678'
const LINE = `![Visits](show:${ID}?h=300,280,260,240,220)`
const show = { kind: 'show', id: ID, heights: [300, 280, 260, 240, 220], title: 'Visits' }

describe('a chart in an answer', () => {
  test('is a block of its own', () => {
    expect(blocksOf(`Before\n\n${LINE}\n\nAfter`).map((b) => b.kind)).toEqual(['para', 'show', 'para'])
    expect(blocksOf(LINE)).toEqual([show] as any)
    expect(blocksOf(`Look: ${LINE} there`).map((b) => b.kind)).toEqual(['para', 'show', 'para'])
    expect(blocksOf(`![A &amp; B](show:${ID})`)).toEqual([{ ...show, heights: [], title: 'A & B' }] as any)
  })

  test('is its title in a table and has nothing to find', () => {
    const [table] = blocksOf(`| a |\n|---|\n| ${LINE} |`) as any[]
    expect(table.rows[0][0]).toEqual([{ text: 'Visits' }])
    expect(textsOf(show as any)).toEqual([])
  })

  test('stays text in code and with a bad id', () => {
    expect(blocksOf(`\`${LINE}\``).map((b) => b.kind)).toEqual(['para'])
    expect(blocksOf('![Visits](show:../../etc)').map((b) => b.kind)).toEqual(['para'])
  })

  test('starts at the taller of the two nearest heights', () => {
    expect(showHeight(show.heights, 361)).toBe(300)
    expect(showHeight([], 361)).toBe(320)
  })
})

describe('the page of a chart', () => {
  const loader = (statuses: number[]) => {
    const asked: HttpRequest[] = []
    const http = async (request: HttpRequest) => {
      asked.push(request)
      const status = statuses.shift()!
      return { status, headers: {}, text: async () => `page ${asked.length}`, stream: () => (async function* () {})() }
    }
    return { asked, load: showLoader({ http }, () => ({ showUrl: (id) => `https://x.invalid/api/show/${id}`, headers: () => ({ authorization: 'Bearer t' }) })) }
  }

  test('is asked for once', async () => {
    const { asked, load } = loader([200])
    expect(await load(ID)).toBe('page 1')
    expect(await load(ID)).toBe('page 1')
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ url: `https://x.invalid/api/show/${ID}`, headers: { authorization: 'Bearer t' } })
  })

  test('is asked for again after a failure, and a missing one says so', async () => {
    const { load } = loader([502, 404, 200])
    await expect(load(ID)).rejects.toThrow('HTTP 502')
    await expect(load(ID)).rejects.toBeInstanceOf(MissingShow)
    expect(await load(ID)).toBe('page 3')
  })
})
