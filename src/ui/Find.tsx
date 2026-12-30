import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Accessible } from 'app-bdchrome'
import { Text, useViewSize, View, type TextInputRef } from 'nitro-ui-renderer'
import type { OlderState, Row } from '../core/contract'
import { counterOf, FIND_TURNS, search, stepFind, type Find } from '../core/find'
import { Field, RoundButton } from './kit'
import type { Finding } from './rows/found'
import { FilesContext, Press } from './rows/parts'
import { weight } from './rows/tokens'
import { color, radius, space, TOUCH, type } from './theme'

const HEIGHT = 104
const FOCUS_AFTER_MS = [400, 900]

export function useFind({ open, rows, older, turns, onOlder, onJump }: {
  open: boolean
  rows: Row[]
  older: OlderState
  turns: number
  onOlder: () => void
  onJump: () => void
}) {
  const [query, setQuery] = useState('')
  const [tools, setTools] = useState(false)
  const [find, setFind] = useState<Find | null>(null)
  const [height, setHeight] = useState(HEIGHT)
  const asked = useRef(-1)
  const jumps = find?.place?.n
  const { reaches } = useContext(FilesContext)

  useEffect(() => {
    if (open) return
    setQuery('')
    setTools(false)
    asked.current = -1
  }, [open])

  useEffect(() => {
    setFind((last) => (open ? search(last, rows, query, tools, reaches) : null))
  }, [open, rows, query, tools, reaches])

  useEffect(() => {
    if (jumps !== undefined) onJump()
  }, [jumps])

  useEffect(() => {
    if (!open || !query || older !== 'more' || turns >= FIND_TURNS || asked.current === turns) return
    asked.current = turns
    onOlder()
  }, [open, query, older, turns])

  const hit = find?.hits[find.index] ?? null
  const finding = useMemo<Finding | null>(
    () => (open ? { query, tools, hit } : null),
    [open, query, tools, hit?.key, hit?.part, hit?.at],
  )

  return {
    open,
    finding,
    place: open ? (find?.place ?? null) : null,
    counter: find ? counterOf(find) : '',
    empty: !find?.hits.length,
    tools,
    height,
    setHeight,
    setQuery,
    toggleTools: () => setTools(!tools),
    step: (by: 1 | -1) => setFind((last) => last && stepFind(search(last, rows, query, tools, reaches), rows, by, reaches)),
  }
}

export function FindBar({ find, onClose }: { find: ReturnType<typeof useFind>; onClose: () => void }) {
  const { ref, size } = useViewSize()
  const input = useRef<TextInputRef>(null)

  useEffect(() => {
    const timers = FOCUS_AFTER_MS.map((ms) => setTimeout(() => input.current?.focus(), ms))
    return () => timers.forEach(clearTimeout)
  }, [])

  useEffect(() => {
    if (size) find.setHeight(Math.ceil(size.height))
  }, [size])

  return (
    <View ref={ref} style={{ background: color.surface2, borderColor: color.line2, cornerRadius: radius.card }} layout={{ flex: 1, borderWidth: 1, padding: space.xs, gap: space.xs }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <View layout={{ flex: 1 }}>
          <Field ref={input} variant="search" icon="search" placeholder="Find in chat" onTextChanged={find.setQuery} />
        </View>
        <RoundButton icon="x" label="Close find" tint={color.muted} fill="transparent" onPress={onClose} />
      </View>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.md }}>
        <Text {...type.sub} color={color.dim} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{find.counter}</Text>
        <Accessible label="Search tool calls" role="button" ripple={color.ripple} style={{ cornerRadius: radius.bubble }}>
          <Press onTap={find.toggleTools} layout={{ height: TOUCH, minWidth: TOUCH, justifyContent: 'center' }}>
            <View style={{ background: find.tools ? color.panel2 : 'transparent', borderColor: color.line2, cornerRadius: radius.pill }} layout={{ borderWidth: 1, paddingHorizontal: space.md, paddingVertical: space.xs }}>
              <Text {...type.sub} fontWeight={weight('semibold')} color={find.tools ? color.text : color.dim} numberOfLines={1} iosRenderer="core-text">{find.tools ? '✓ Tools' : 'Tools'}</Text>
            </View>
          </Press>
        </Accessible>
        <RoundButton icon="arrow-up" label="Previous match" tint={find.empty ? color.off : color.text} fill="transparent" disabled={find.empty} onPress={() => find.step(-1)} />
        <RoundButton icon="arrow-down" label="Next match" tint={find.empty ? color.off : color.text} fill="transparent" disabled={find.empty} onPress={() => find.step(1)} />
      </View>
    </View>
  )
}
