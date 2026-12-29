import { expect, mock, test } from 'bun:test'

mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' } }))
mock.module('app-bdchrome', () => ({ BDChrome: { osVersion: () => 26, fontScale: () => 1 } }))
mock.module('nitro-ui-renderer', () => ({
  View: 'View',
  useKeyboardInset: () => 300,
  useSafeAreaInsets: () => ({ top: 20, right: 40, bottom: 10, left: 50 }),
}))

const { KeyboardInset } = await import('../src/ui/KeyboardInset')

const layoutOf = (props: { keyboard?: boolean }) => KeyboardInset({ children: null, ...props }).props.layout

test('leaves the top and the sides to the screen and keeps the bottom above the keyboard', () => {
  expect(layoutOf({})).toEqual({ flex: 1, paddingBottom: 310 })
  expect(layoutOf({ keyboard: false }).paddingBottom).toBe(10)
})
