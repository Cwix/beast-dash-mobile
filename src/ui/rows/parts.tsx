import { createContext, useContext, useMemo, useRef, type ReactNode } from 'react'
import { BDChrome } from 'app-bdchrome'
import { RichText, type RichTextRef } from 'app-bdtext'
import { GestureRecognizerState, LongPressGestureRecognizer, ScrollView, ScrollViewContent, TapGestureRecognizer, View, type ViewProps } from 'nitro-ui-renderer'
import type { Run } from '../../core/contract'
import { isWebLink, shownRuns } from '../../core/markdown'
import { createSaves, type Saves } from '../../core/saves'
import type { Shown } from '../../platform/viewer'
import { openLink } from './actions'
import { useMarks } from './found'
import { textRun, useLinkIcons } from './linkIcons'
import { color, line, MONO_ADVANCE, radius, space, textScale, type } from './tokens'

const LINK_HOLD = 0.4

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

export type Files = {
  reaches(link: string): boolean
  open(link: string): void
  menu(link: string, tile?: boolean): void
  show(pictures: Shown[], index: number): void
  play(path: string): void
  copyPicture(path: string): Promise<void>
  sharePicture(path: string): Promise<void>
  poster(path: string): Promise<ArrayBuffer>
  seconds(path: string): number | undefined
  page(id: string): Promise<string>
  saves: Saves
}

export const FilesContext = createContext<Files>({
  reaches: () => false,
  open: () => {},
  menu: () => {},
  show: () => {},
  play: () => {},
  copyPicture: () => Promise.reject(new Error('No picture here')),
  sharePicture: () => Promise.reject(new Error('No picture here')),
  poster: () => Promise.reject(new Error('No video here')),
  seconds: () => undefined,
  page: () => Promise.reject(new Error('No chart here')),
  saves: createSaves({ save: () => Promise.reject(new Error('No file here')), after: () => () => {} }),
})

export function useLink() {
  const files = useContext(FilesContext)
  return (link: string) => (isWebLink(link) ? () => openLink(link) : files.reaches(link) ? () => files.open(link) : undefined)
}

type RichProps = { runs: Run[]; fontSize?: number; tint?: string; part?: number }

const richProps = ({ fontSize = type.body.fontSize, tint = color.text }: Omit<RichProps, 'runs'>) => ({
  size: fontSize,
  lineHeight: textLines.get(fontSize) ?? line(fontSize),
  color: tint,
  codeSize: Math.min(fontSize, type.monoIn.fontSize),
  codeColor: color.inlineCode,
})

function Linked({ runs: marked, ...props }: RichProps) {
  const files = useContext(FilesContext)
  const linkOf = useLink()
  const runs = useLinkIcons(marked)
  const text = useRef<RichTextRef>(null)
  const held = useRef(false)
  const hold = useMemo(() => {
    const recognizer = new LongPressGestureRecognizer()
    recognizer.minimumPressDuration = LINK_HOLD
    return recognizer
  }, [])
  const linkUnder = () => {
    if (!text.current) return
    const { x, y } = hold.location(text.current)
    return text.current.linkAt(x, y)
  }
  hold.gestureRecognizerShouldBegin = () => linkUnder() !== undefined
  hold.onLongPress = ({ state }) => {
    if (state === GestureRecognizerState.Changed) return
    if (state !== GestureRecognizerState.Began) {
      setTimeout(() => { held.current = false })
      return
    }
    const link = linkUnder()
    if (link === undefined) return
    held.current = true
    BDChrome.haptic('light')
    files.menu(link)
  }
  return (
    <View gestureRecognizers={[hold]}>
      <RichText ref={text} runs={runs} {...richProps(props)} linkColor={color.accent2} onLink={(link) => held.current || linkOf(link)?.()} />
    </View>
  )
}

export function Rich(props: RichProps) {
  const { reaches } = useContext(FilesContext)
  const runs = useMarks(shownRuns(props.runs, reaches), props.part)
  return runs.some((run) => run.link) ? <Linked {...props} runs={runs} /> : <RichText runs={runs.map(textRun)} {...richProps(props)} />
}

export function Sideways({ width, children }: { width: number; children: ReactNode }) {
  return (
    <ScrollView layout={{ flex: 0, flexDirection: 'row' }}>
      <ScrollViewContent layout={{ flexGrow: 1, flexShrink: 0, width }}>{children}</ScrollViewContent>
    </ScrollView>
  )
}

export function Mono({ text, color: ink = color.text, part }: { text: string; color?: string; part?: number }) {
  const runs = useMarks([{ text, code: true }], part).map(textRun)
  const longest = text.split('\n').reduce((n, l) => Math.max(n, l.length), 1)
  return (
    <Sideways width={Math.ceil(longest * type.mono.fontSize * MONO_ADVANCE * textScale()) + space.md * 2}>
      <View layout={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
        <RichText runs={runs} size={type.mono.fontSize} lineHeight={type.mono.lineHeight} color={ink} />
      </View>
    </Sideways>
  )
}

export function Panel({ children, background = color.code, corner = radius.md }: { children: ReactNode; background?: string; corner?: number }) {
  return <View style={{ background, borderColor: color.line, cornerRadius: corner }} layout={{ borderWidth: 1, overflow: 'hidden' }}>{children}</View>
}
