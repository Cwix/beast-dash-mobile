import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { RichText } from 'app-bdtext'
import { GestureRecognizerState, LongPressGestureRecognizer, ScrollView, ScrollViewContent, TapGestureRecognizer, Text, View, type ViewProps } from 'nitro-ui-renderer'
import type { Run } from '../../core/contract'
import { isWebLink } from '../../core/markdown'
import type { Shown } from '../../platform/viewer'
import { openLink } from './actions'
import { useMarks } from './found'
import { color, line, MONO_ADVANCE, radius, size, space, textScale, type } from './tokens'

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

const textLines = new Map([type.body, type.headline, type.rowTitle, type.callout, type.sub].map((font) => [font.fontSize, font.lineHeight]))

export type Files = {
  reaches(link: string): boolean
  open(link: string): void
  show(pictures: Shown[], index: number): void
  play(path: string): void
  poster(path: string): Promise<ArrayBuffer>
  seconds(path: string): number | undefined
}

export const FilesContext = createContext<Files>({
  reaches: () => false,
  open: () => {},
  show: () => {},
  play: () => {},
  poster: () => Promise.reject(new Error('No video here')),
  seconds: () => undefined,
})

export function useLink() {
  const files = useContext(FilesContext)
  return (link: string) => (isWebLink(link) ? () => openLink(link) : files.reaches(link) ? () => files.open(link) : undefined)
}

export function Rich({ runs, fontSize = type.body.fontSize, tint = color.text, part }: { runs: Run[]; fontSize?: number; tint?: string; part?: number }) {
  const linkOf = useLink()
  const shown = useMarks(runs, part).map((run) => {
    if (!run.link || linkOf(run.link)) return run
    const { link, ...text } = run
    return text
  })
  return <RichText runs={shown} size={fontSize} lineHeight={textLines.get(fontSize) ?? line(fontSize)} color={tint} codeSize={Math.min(fontSize, type.monoIn.fontSize)} codeColor={color.inlineCode} linkColor={color.accent2} selectable={false} onLink={(link) => linkOf(link)?.()} />
}

export function Label({ children, fontSize = size.sm, tint = color.dim, weight, lines }: { children: string; fontSize?: number; tint?: string; weight?: 'medium' | 'semibold'; lines?: number }) {
  return (
    <Text fontSize={fontSize} color={tint} fontWeight={weight ?? 'regular'} numberOfLines={lines ?? 0} ellipsizeMode="tail" layout={{ flexShrink: 1 }}>
      {children}
    </Text>
  )
}

export function Sideways({ width, children }: { width: number; children: ReactNode }) {
  return (
    <ScrollView layout={{ flex: 0, flexDirection: 'row' }}>
      <ScrollViewContent layout={{ flexGrow: 1, flexShrink: 0, width }}>{children}</ScrollViewContent>
    </ScrollView>
  )
}

export function Mono({ text, fontSize, tint, size: points = fontSize ?? type.mono.fontSize, color: ink = tint ?? color.text, bold, part }: { text: string; fontSize?: number; tint?: string; size?: number; color?: string; bold?: boolean; part?: number }) {
  const runs = useMarks([{ text, code: true, bold }], part)
  const longest = text.split('\n').reduce((n, l) => Math.max(n, l.length), 1)
  return (
    <Sideways width={Math.ceil(longest * points * MONO_ADVANCE * textScale()) + space.md * 2}>
      <View layout={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
        <RichText runs={runs} size={points} lineHeight={points === type.mono.fontSize ? type.mono.lineHeight : line(points)} color={ink} selectable={false} />
      </View>
    </Sideways>
  )
}

export function Panel({ children, background = color.code, corner = radius.md }: { children: ReactNode; background?: string; corner?: number }) {
  return <View style={{ background, borderColor: color.line, cornerRadius: corner }} layout={{ borderWidth: 1, overflow: 'hidden' }}>{children}</View>
}
