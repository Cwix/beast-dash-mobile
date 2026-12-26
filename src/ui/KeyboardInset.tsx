import type { ReactNode } from 'react'
import { useKeyboardInset, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { color } from './theme'

export function KeyboardInset({ children, keyboard = true }: { children: ReactNode; keyboard?: boolean }) {
  const safe = useSafeAreaInsets()
  const inset = useKeyboardInset()
  return (
    <View
      style={{ background: color.bg }}
      layout={{ flex: 1, paddingTop: safe.top, paddingLeft: safe.left, paddingRight: safe.right, paddingBottom: safe.bottom + (keyboard ? inset : 0) }}
    >
      {children}
    </View>
  )
}
