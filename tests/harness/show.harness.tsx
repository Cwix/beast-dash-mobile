import { ShowPage } from 'app-bdchrome'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { View, type ViewRef } from 'nitro-ui-renderer'
import { blocksOf } from '../../src/core/markdown'
import { MissingShow } from '../../src/core/shows'
import type { RowActions } from '../../src/ui/rows/actions'
import { BlockView } from '../../src/ui/rows/Blocks'
import { FilesContext, type Files } from '../../src/ui/rows/parts'

const BRIDGE = `const send = h => window.webkit?.messageHandlers?.bdShow ? webkit.messageHandlers.bdShow.postMessage(h) : BDShow.postMessage(String(h));`
const page = (body: string, script = '') => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}</style>${body}<script>${BRIDGE}${script}</script>`
const box = (height: number) => page(`<div style="height:${height}px"></div>`, `send(document.body.offsetHeight)`)

const reportOf = async (html: string) => {
  const heights: number[] = []
  const { unmount } = await render(<ShowPage html={html} onHeight={(height) => heights.push(height)} layout={{ width: 300, height: 100 }} />)
  await waitFor(() => expect(heights.length).toBeGreaterThan(0), { timeout: 10_000 })
  await unmount()
  return heights
}

describe('ShowPage', () => {
  it('reports the height of the page', async () => {
    expect(await reportOf(box(234))).toEqual([234])
  })

  it('lays the page out at the width of the view', async () => {
    expect(await reportOf(page('', 'send(innerWidth)'))).toEqual([300])
  })

  it('takes only a finite number', async () => {
    expect(await reportOf(page('', 'try { send("x") } catch {} try { send(NaN) } catch {} setTimeout(() => send(50), 200)'))).toEqual([50])
  })

  it('has no origin and stays on its page', async () => {
    expect(await reportOf(page('', 'let kept = 1; try { localStorage.length } catch { kept = 0 } send(origin === "null" && !kept ? 1 : 0)'))).toEqual([1])
    expect(await reportOf(page('', 'location.href = "https://example.com/"; setTimeout(() => send(7), 1500)'))).toEqual([7])
  })

  it('opens nothing without a tap', async () => {
    expect(await reportOf(page('<a id="a" href="https://example.com/" target="_blank">x</a>', 'a.click(); window.open("https://example.com/"); setTimeout(() => send(9), 1500)'))).toEqual([9])
  })

  it('shows a new page', async () => {
    const heights: number[] = []
    const shown = (html: string) => <ShowPage html={html} onHeight={(height) => heights.push(height)} layout={{ width: 300, height: 100 }} />
    const { rerender } = await render(shown(box(120)))
    await waitFor(() => expect(heights).toEqual([120]), { timeout: 10_000 })
    await rerender(shown(box(180)))
    await waitFor(() => expect(heights).toEqual([120, 180]), { timeout: 10_000 })
  })
})

describe('a chart block', () => {
  const [block] = blocksOf('![Visits](show:abcdefgh12345678?h=300,280,260,240,220)')
  const files = (load: Files['page']): Files => ({ page: load }) as Files
  const chart = (load: Files['page'], ref: (view: ViewRef | null) => void) => (
    <FilesContext.Provider value={files(load)}>
      <View layout={{ width: 340, alignSelf: 'flex-start' }}>
        <View ref={ref}>
          <BlockView id="a" block={block!} actions={{} as RowActions} />
        </View>
      </View>
    </FilesContext.Provider>
  )

  it('keeps the place of the chart and then takes the height of the page', async () => {
    let view: ViewRef | null = null
    let answer = (_: string) => {}
    await render(chart(() => new Promise((done) => { answer = done }), (next) => { view = next }))
    expect(Math.round(view!.getFrame().height)).toBe(300)
    answer(box(420))
    await waitFor(() => expect(Math.round(view!.getFrame().height)).toBe(420), { timeout: 10_000 })
  })

  it('is two lines of text when the chart is gone', async () => {
    let view: ViewRef | null = null
    await render(chart(() => Promise.reject(new MissingShow('a')), (next) => { view = next }))
    await waitFor(() => expect(view!.getFrame().height).toBeLessThan(80))
  })
})
