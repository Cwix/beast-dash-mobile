import { useMemo, type ReactNode } from 'react'
import { RichText } from 'app-bdtext'
import { GestureRecognizerState, LongPressGestureRecognizer, ScrollView, ScrollViewContent, TapGestureRecognizer, Text, View, type ViewProps } from 'nitro-ui-renderer'
import type { Run } from '../../core/contract'
import { openLink } from './actions'
import { color, line, MONO_ADVANCE, radius, size, space, TOUCH, type } from './tokens'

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

const textLines = new Map([type.body, type.headline, type.rowTitle, type.sub].map((font) => [font.fontSize, font.lineHeight]))

export function Rich({ runs, fontSize = type.body.fontSize, tint = color.text }: { runs: Run[]; fontSize?: number; tint?: string }) {
  return <RichText runs={runs} size={fontSize} lineHeight={textLines.get(fontSize) ?? line(fontSize)} color={tint} codeSize={Math.min(fontSize, type.monoIn.fontSize)} codeColor={color.inlineCode} linkColor={color.accent2} selectable={false} onLink={openLink} />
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

export function Mono({ text, fontSize, tint, size: points = fontSize ?? type.mono.fontSize, color: ink = tint ?? color.text, bold }: { text: string; fontSize?: number; tint?: string; size?: number; color?: string; bold?: boolean }) {
  const longest = text.split('\n').reduce((n, l) => Math.max(n, l.length), 1)
  return (
    <Sideways width={Math.ceil(longest * points * MONO_ADVANCE) + space.md * 2}>
      <View layout={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
        <RichText runs={[{ text, code: true, bold }]} size={points} lineHeight={points === type.mono.fontSize ? type.mono.lineHeight : line(points)} color={ink} selectable={false} />
      </View>
    </Sideways>
  )
}

export function Panel({ children, background = color.code, corner = radius.md }: { children: ReactNode; background?: string; corner?: number }) {
  return <View style={{ background, borderColor: color.line, cornerRadius: corner }} layout={{ borderWidth: 1, overflow: 'hidden' }}>{children}</View>
}
