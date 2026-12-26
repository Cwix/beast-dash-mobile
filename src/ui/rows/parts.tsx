import { useMemo, type ReactNode } from 'react'
import { RichText } from 'app-bdtext'
import { GestureRecognizerState, LongPressGestureRecognizer, ScrollView, ScrollViewContent, TapGestureRecognizer, Text, View, type ViewProps } from 'nitro-ui-renderer'
import type { Run } from '../../core/contract'
import { openLink } from './actions'
import { color, line, MONO_ADVANCE, radius, size, space, TOUCH } from './tokens'

export function Press({ onTap, onHold, children, ...props }: ViewProps & { onTap?: () => void; onHold?: () => void; children?: ReactNode }) {
  const tap = useMemo(() => new TapGestureRecognizer(), [])
  const hold = useMemo(() => new LongPressGestureRecognizer(), [])
  tap.onTap = () => onTap?.()
  hold.onLongPress = ({ state }) => {
    if (state === GestureRecognizerState.Began) onHold?.()
  }
  return (
    <View {...props} gestureRecognizers={[...(onTap ? [tap] : []), ...(onHold ? [hold] : [])]}>
      {children}
    </View>
  )
}

export function Rich({ runs, fontSize = size.md, tint = color.text }: { runs: Run[]; fontSize?: number; tint?: string }) {
  return <RichText runs={runs} size={fontSize} lineHeight={line(fontSize)} color={tint} selectable={false} onLink={openLink} />
}

export function Label({ children, fontSize = size.sm, tint = color.dim, weight, lines }: { children: string; fontSize?: number; tint?: string; weight?: 'medium' | 'semibold'; lines?: number }) {
  return (
    <Text fontSize={fontSize} color={tint} fontWeight={weight ?? 'regular'} numberOfLines={lines ?? 0} ellipsizeMode="tail" layout={{ flexShrink: 1 }}>
      {children}
    </Text>
  )
}

export function Button({ title, tint = color.accent, onTap }: { title: string; tint?: string; onTap: () => void }) {
  return (
    <Press onTap={onTap} layout={{ minHeight: TOUCH, minWidth: TOUCH, paddingHorizontal: space.sm, justifyContent: 'center', alignItems: 'center' }}>
      <Label tint={tint} weight="medium">{title}</Label>
    </Press>
  )
}

export function Sideways({ width, children }: { width: number; children: ReactNode }) {
  return (
    <ScrollView layout={{ flex: 0, flexDirection: 'row' }}>
      <ScrollViewContent layout={{ flexShrink: 0, width }}>{children}</ScrollViewContent>
    </ScrollView>
  )
}

export function Mono({ text, fontSize = size.sm, tint = color.text }: { text: string; fontSize?: number; tint?: string }) {
  const longest = text.split('\n').reduce((n, l) => Math.max(n, l.length), 1)
  return (
    <Sideways width={Math.ceil(longest * fontSize * MONO_ADVANCE) + space.md * 2}>
      <View layout={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
        <Rich runs={[{ text, code: true }]} fontSize={fontSize} tint={tint} />
      </View>
    </Sideways>
  )
}

export function Panel({ children, background = color.code }: { children: ReactNode; background?: string }) {
  return <View style={{ background, cornerRadius: radius.md }} layout={{ overflow: 'hidden' }}>{children}</View>
}
