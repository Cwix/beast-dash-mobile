import { expect, mock, test } from 'bun:test'

mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' } }))
mock.module('app-bdchrome', () => ({ BDChrome: { osVersion: () => 26, fontScale: () => 1 } }))
mock.module('nitro-ui-renderer', () => ({
  View: 'View',
  useKeyboardInset: () => 300,
  useSafeAreaInsets: () => ({ top: 20, right: 40, bottom: 10, left: 50 }),
}))

const { KeyboardInset } = await import('../src/ui/KeyboardInset')

const layoutOf = (props: { keyboard?: boolean; edge?: boolean }) => KeyboardInset({ children: null, ...props }).props.layout

test('keeps the content inside the safe area and above the keyboard', () => {
  expect(layoutOf({})).toEqual({ flex: 1, paddingTop: 20, paddingLeft: 50, paddingRight: 40, paddingBottom: 310 })
})

test('edge leaves the top and the sides to the screen and keeps the bottom', () => {
  expect(layoutOf({ edge: true })).toEqual({ flex: 1, paddingTop: 0, paddingLeft: 0, paddingRight: 0, paddingBottom: 310 })
  expect(layoutOf({ edge: true, keyboard: false }).paddingBottom).toBe(10)
})
