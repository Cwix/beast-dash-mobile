import { Accessible, BDChrome, Dots, PasteButton, Ring, Shimmer, Spinner, Wave, type AccessibleProps } from 'app-bdchrome'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { LiquidGlassView } from 'nitro-ui-glass'
import { TapGestureRecognizer, TextInput, View, type TextInputRef, type ViewSpec } from 'nitro-ui-renderer'

const size = (view: ViewSpec | null) => {
  const frame = view!.getFrame()
  return { width: Math.round(frame.width), height: Math.round(frame.height) }
}

describe('BDChrome', () => {
  it('reads the system', () => {
    expect(BDChrome.osVersion()).toBeGreaterThanOrEqual(17)
    expect(Number.isInteger(BDChrome.osVersion())).toBe(true)
    expect(typeof BDChrome.reduceMotion()).toBe('boolean')
    expect(typeof BDChrome.reduceTransparency()).toBe('boolean')
    expect(BDChrome.fontScale()).toBeGreaterThan(0.5)
    expect(BDChrome.fontScale()).toBeLessThan(4)
  })

  it('takes every haptic', () => {
    for (const kind of ['light', 'medium', 'success', 'warning'] as const) BDChrome.haptic(kind)
  })

  it('puts the caret behind a text that was set', async () => {
    let input: TextInputRef | null = null
    let caret = -1
    await render(<TextInput multiline ref={(view) => { input = view }} onSelectionChanged={(change) => { caret = change.selectedTextRange?.start ?? -1 }} layout={{ height: 80 }} />)
    input!.focus()
    await waitFor(() => expect(input!.isFocused).toBe(true))
    input!.setText('Hello there')
    BDChrome.caretToEnd()
    await waitFor(() => expect(caret).toBe(11))
    input!.blur()
  })

  it('finds a deeply nested field at once', async () => {
    let input: TextInputRef | null = null
    let nested = <TextInput ref={(view) => { input = view }} layout={{ height: 40 }} />
    for (let depth = 0; depth < 16; depth++) nested = <View style={{ background: '#101010' }}>{nested}</View>
    await render(nested)
    input!.focus()
    await waitFor(() => expect(input!.isFocused).toBe(true))
    const started = Date.now()
    BDChrome.caretToEnd()
    expect(Date.now() - started).toBeLessThan(100)
    input!.blur()
  })
})

describe('Accessible', () => {
  let outer: ViewSpec | null = null
  let inner: ViewSpec | null = null
  const tap = new TapGestureRecognizer()

  const icon = (props: Partial<AccessibleProps>) => (
    <View layout={{ flex: 1, alignItems: 'flex-start' }}>
      <Accessible label="Send" role="button" {...props} ref={(view) => { outer = view }}>
        <LiquidGlassView interactive>
          <View ref={(view) => { inner = view }} gestureRecognizers={[tap]} layout={{ width: 44, height: 44 }} />
        </LiquidGlassView>
      </Accessible>
    </View>
  )

  it('takes the size of its child', async () => {
    await render(icon({}))
    expect(size(outer)).toEqual({ width: 44, height: 44 })
    expect(inner!.getFrameInWindow()).toEqual(outer!.getFrameInWindow())
  })

  it('takes new props and loses them again', async () => {
    const { rerender } = await render(icon({}))
    const roles: AccessibleProps['role'][] = ['button', 'header', 'image', 'text']
    for (const role of roles) {
      await rerender(icon({ role, label: role, disabled: true, selected: true, hidden: true, ripple: '#ffffff24', style: { cornerRadius: 16 } }))
      await rerender(icon({ role }))
    }
    expect(size(outer)).toEqual({ width: 44, height: 44 })
  })
})

describe('Spinner', () => {
  let ring: ViewSpec | null = null

  const spinner = (dp: number, animating: boolean, color = '#56b6f2') => (
    <View layout={{ flex: 1, alignItems: 'flex-start' }}>
      <Spinner color={color} size={dp} lineWidth={2} animating={animating} ref={(view) => { ring = view }} />
    </View>
  )

  it('is as big as it is told', async () => {
    const { rerender } = await render(spinner(14, true))
    expect(size(ring)).toEqual({ width: 14, height: 14 })
    await rerender(spinner(20, true, '#ff0000'))
    expect(size(ring)).toEqual({ width: 20, height: 20 })
  })

  it('starts, stops and goes away', async () => {
    const { rerender, unmount } = await render(spinner(14, false))
    await rerender(spinner(14, true))
    await rerender(spinner(14, false))
    await rerender(spinner(14, true))
    await unmount()
  })
})

describe('Shimmer', () => {
  let band: ViewSpec | null = null

  const sweep = (active: boolean, pulse = false) => (
    <View layout={{ flex: 1, alignItems: 'flex-start' }}>
      <Shimmer active={active} pulse={pulse} ref={(view) => { band = view }}>
        <View layout={{ width: 120, height: 20 }} />
        <View layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />
      </Shimmer>
    </View>
  )

  it('takes the size of its first child', async () => {
    await render(sweep(true))
    expect(size(band)).toEqual({ width: 120, height: 20 })
  })

  it('starts, stops, pulses and goes away', async () => {
    const { rerender, unmount } = await render(sweep(false))
    await rerender(sweep(true))
    await rerender(sweep(false))
    await rerender(sweep(true, true))
    await unmount()
  })
})

describe('Ring', () => {
  let ring: ViewSpec | null = null

  const context = (pct: number, mark: number | undefined, color = '#55dba0') => (
    <View layout={{ flex: 1, alignItems: 'flex-start' }}>
      <Ring color={color} trackColor="#ffffff1c" markColor="#ffffff" pct={pct} mark={mark} layout={{ width: 14, height: 14 }} ref={(view) => { ring = view }} />
    </View>
  )

  it('takes every fill, loses its mark and goes away', async () => {
    const { rerender, unmount } = await render(context(0, 80))
    expect(size(ring)).toEqual({ width: 14, height: 14 })
    await rerender(context(44, undefined, '#ff0000'))
    await rerender(context(100, 100))
    expect(size(ring)).toEqual({ width: 14, height: 14 })
    await unmount()
  })
})

describe('Dots', () => {
  let dots: ViewSpec | null = null

  const context = (square: boolean, active: boolean, color = '#d97757') => (
    <View layout={{ flex: 1, alignItems: 'flex-start' }}>
      <Dots color={color} square={square} active={active} layout={{ width: 26, height: 20 }} ref={(view) => { dots = view }} />
    </View>
  )

  it('switches between the ring and the square, running and still, and goes away', async () => {
    const { rerender, unmount } = await render(context(false, true))
    expect(size(dots)).toEqual({ width: 26, height: 20 })
    await rerender(context(true, true))
    await rerender(context(false, true, '#ff0000'))
    await rerender(context(true, false))
    await rerender(context(false, false))
    expect(size(dots)).toEqual({ width: 26, height: 20 })
    await unmount()
  })
})

describe('PasteButton', () => {
  let button: ViewSpec | null = null

  const context = (disabled: boolean, fill = '#d97757') => (
    <View layout={{ width: 300 }}>
      <PasteButton title="Paste" fill={fill} ink="#000000" disabled={disabled} onPaste={() => {}} layout={{ height: 52 }} ref={(view) => { button = view }} />
    </View>
  )

  it('fills the width, turns off and on, changes its color and goes away', async () => {
    const { rerender, unmount } = await render(context(false))
    expect(size(button)).toEqual({ width: 300, height: 52 })
    await rerender(context(true))
    await rerender(context(false, '#ffffff'))
    expect(size(button)).toEqual({ width: 300, height: 52 })
    await unmount()
  })
})

describe('Wave', () => {
  let wave: ViewSpec | null = null

  const line = (level: number, color = '#56b6f2') => (
    <View layout={{ width: 300 }}>
      <Wave color={color} level={level} layout={{ height: 72 }} ref={(view) => { wave = view }} />
    </View>
  )

  it('fills the width, takes new levels and goes away', async () => {
    const { rerender, unmount } = await render(line(0))
    expect(size(wave)).toEqual({ width: 300, height: 72 })
    await rerender(line(1, '#ff0000'))
    expect(size(wave)).toEqual({ width: 300, height: 72 })
    await unmount()
  })
})
