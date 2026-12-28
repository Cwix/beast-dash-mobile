import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Keyboard, List, ListDataSource, TapGestureRecognizer, View, type ListDataSourceConfig, type ListItem, type ListRenderers, type ScrollEvent, type ViewDefinitionMap } from 'nitro-ui-renderer'
import type { Row, RowData, RowKind } from '../core/contract'
import type { Place } from '../core/find'
import { Found } from './rows/found'

export interface ChatListProps {
  rows: Row[]
  renderers: ListRenderers<RowData>
  onNearTop: () => void
  following: boolean
  onFollowingChange: (following: boolean) => void
  onTap?: () => void
  topInset?: number
  place?: Place | null
}

type ViewRef = ViewDefinitionMap['View']['view']
type Item = ListItem<RowData> & { hash: string }

const END_TOLERANCE = 4
const NEAR_TOP_ROWS = 12
const IDLE_MS = 120
const ESTIMATED_ROW_HEIGHT = 80

const kinds = Object.keys({
  user: 0, para: 0, heading: 0, list: 0, quote: 0, code: 0, table: 0, image: 0,
  tools: 0, event: 0, divider: 0, ask: 0, outbox: 0, end: 0,
} satisfies Record<RowKind, number>) as RowKind[]

const sameHash = (a: object, b: object) => (a as Item).hash === (b as Item).hash

const config: ListDataSourceConfig<RowData> = {
  isContentEqualByType: Object.fromEntries(kinds.map((kind) => [kind, sameHash])),
}

const itemsOf = (rows: Row[]) => rows.map(({ key, kind, hash, data }) => ({ key, type: kind, hash, data }) as Item)

const hideKeyboard = () => void Keyboard.dismiss()

function Bound({ index, onBind, children }: { index: number; onBind: (index: number) => void; children: ReactNode }) {
  useLayoutEffect(() => onBind(index), [index, onBind])
  return children
}

export function ChatList({ rows, renderers, onNearTop, following, onFollowingChange, onTap = hideKeyboard, topInset, place = null }: ChatListProps) {
  const [source] = useState(() => new ListDataSource<RowData>(config))
  const [request, setRequest] = useState(0)
  const viewport = useRef<ViewRef>(null)
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => onTap()
    return recognizer
  }, [onTap])
  const end = useRef<ViewRef>(null)
  const latest = useRef({ rows, following, onNearTop, onFollowingChange })
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined)
  const frame = useRef<number>(undefined)
  const scroll = useRef({ offset: 0, height: 0, movedUp: false, lowest: Infinity, asked: '' })

  const whereIsEnd = useCallback(() => {
    if (viewport.current === null || end.current === null) return 'below'
    const list = viewport.current.getFrameInWindow()
    const row = end.current.getFrameInWindow()
    if (row.width === 0) return 'below'
    const distance = row.y + row.height - list.y - list.height
    if (distance > END_TOLERANCE) return 'below'
    return distance > -list.height / 2 || scroll.current.offset <= 0 ? 'visible' : 'unknown'
  }, [])

  const settle = useCallback(() => {
    const state = scroll.current
    idle.current = undefined
    state.asked = ''
    if (whereIsEnd() === 'visible') {
      if (!latest.current.following) latest.current.onFollowingChange(true)
      else if (state.movedUp) setRequest((count) => count + 1)
    } else if (latest.current.following && !state.movedUp) {
      setRequest((count) => count + 1)
    }
    state.movedUp = false
  }, [whereIsEnd])

  const afterScroll = useCallback(() => {
    const state = scroll.current
    frame.current = undefined
    if (!state.movedUp) return
    if (latest.current.following && whereIsEnd() === 'below') latest.current.onFollowingChange(false)
    const first = latest.current.rows[0]?.key ?? ''
    if (state.lowest >= NEAR_TOP_ROWS || state.asked === first) return
    state.asked = first
    latest.current.onNearTop()
  }, [whereIsEnd])

  const onScroll = useCallback(({ contentOffset }: ScrollEvent) => {
    const state = scroll.current
    const height = viewport.current?.getFrameInWindow().height ?? 0
    if (contentOffset.y < state.offset - 0.5 && height === state.height) state.movedUp = true
    state.height = height
    state.offset = contentOffset.y
    clearTimeout(idle.current)
    idle.current = setTimeout(settle, IDLE_MS)
    frame.current ??= requestAnimationFrame(afterScroll)
  }, [afterScroll, settle])

  const onBind = useCallback((index: number) => {
    scroll.current.lowest = Math.min(scroll.current.lowest, index)
  }, [])

  const bound = useMemo(() => {
    const wrap = (kind: RowKind) => (info: { item: ListItem<RowData>; index: number }) => {
      const render = renderers[kind] as (info: { item: ListItem<RowData>; index: number }) => ReactNode
      const content = <Bound index={info.index} onBind={onBind}><Found rowKey={info.item.key} kind={kind}>{render(info)}</Found></Bound>
      return kind === 'end' ? <View ref={end}>{content}</View> : content
    }
    return Object.fromEntries(kinds.map((kind) => [kind, wrap(kind)])) as unknown as ListRenderers<RowData>
  }, [onBind, renderers])

  useLayoutEffect(() => {
    if (rows[0]?.key !== latest.current.rows[0]?.key) scroll.current.lowest = Infinity
    latest.current = { rows, following, onNearTop, onFollowingChange }
  }, [rows, following, onNearTop, onFollowingChange])

  useLayoutEffect(() => {
    source.replaceData(itemsOf(rows))
    idle.current ??= setTimeout(settle, IDLE_MS)
  }, [rows, settle, source])

  useEffect(() => () => {
    clearTimeout(idle.current)
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
  }, [])

  const last = rows.at(-1)
  const tail = following && last !== undefined
    ? { type: last.kind, key: last.key, alignment: request % 2 === 0 ? 1 : 0 }
    : undefined
  const anchor = place ? { type: place.type, key: place.key, alignment: place.alignment } : tail

  return (
    <View ref={viewport} gestureRecognizers={[tap]} layout={{ flex: 1 }}>
      <List dataSource={source} renderers={bound} anchorItem={anchor} estimatedItemSize={ESTIMATED_ROW_HEIGHT} contentPadding={{ top: topInset }} onScroll={onScroll} />
    </View>
  )
}
