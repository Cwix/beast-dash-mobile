import type { ReactNode } from 'react'
import { useKeyboardInset, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { color } from './theme'

export function KeyboardInset({ children, keyboard = true, edge = false }: { children: ReactNode; keyboard?: boolean; edge?: boolean }) {
  const safe = useSafeAreaInsets()
  const inset = useKeyboardInset()
  return (
    <View
      style={{ background: color.bg }}
      layout={{
        flex: 1,
        paddingTop: edge ? 0 : safe.top,
        paddingLeft: edge ? 0 : safe.left,
        paddingRight: edge ? 0 : safe.right,
        paddingBottom: safe.bottom + (keyboard ? inset : 0),
      }}
    >
      {children}
    </View>
  )
}
