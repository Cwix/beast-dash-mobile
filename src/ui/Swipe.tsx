import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Accessible, BDChrome } from 'app-bdchrome'
import { GestureRecognizerState, PanGestureRecognizer, Text, View, type ViewRef, type ViewSpec } from 'nitro-ui-renderer'
import { Press } from './rows/parts'
import { color, motion, radius, space, type } from './theme'

const ACTION_WIDTH = 88
const FLING_SECONDS = 0.1
const LEAVE_MS = 350
const DROP_MS = 5000
const DOTS = [0, 1, 2]
const DOT_CYCLE = 1200
const DOT_DELAY = 160
const DOT_REST = 0.25

export type Removal<T> = { busy: boolean; error: string; item?: T; before?: string[]; gone?: boolean }
export type Removals<T> = ReadonlyMap<string, Removal<T>>
export type SwipeActions = {
  grab: (id: string) => void
  swipe: (id: string, open: boolean) => void
  remove: (id: string) => void
}
export type SwipeData = {
  id: string
  swiped: boolean
  busy: boolean
  leaving: boolean
  error: string
  grab: () => void
  swipe: (open: boolean) => void
  remove: () => void
}

export const swipeOffset = (from: number, dx: number): number => Math.max(-ACTION_WIDTH, Math.min(0, from + dx))

export const staysOpen = (offset: number, velocity: number): boolean => offset + velocity * FLING_SECONDS < -ACTION_WIDTH / 2

export function dotLift(ms: number): number {
  const phase = (Math.max(0, ms) % DOT_CYCLE) / DOT_CYCLE
  return phase < 0.6 ? Math.sin((Math.PI * phase) / 0.6) ** 2 : 0
}

export const leavingOf = <T,>(items: T[], removals: Removals<T>, idOf: (item: T) => string): T[] =>
  [...removals.values()].flatMap(({ busy, item }) => (busy && item && !items.some((one) => idOf(one) === idOf(item)) ? [item] : []))

export function settledRemovals<T>(items: T[], removals: Removals<T>, idOf: (item: T) => string): Removals<T> {
  const next = [...removals].flatMap(([id, removal]): [string, Removal<T>][] => {
    const here = items.some((item) => idOf(item) === id)
    if (here ? removal.gone : !removal.busy) return []
    return [[id, here || removal.gone ? removal : { ...removal, gone: true }]]
  })
  return next.length === removals.size && next.every(([id, removal]) => removals.get(id) === removal) ? removals : new Map(next)
}

export function withLeaving<T>(items: T[], removals: Removals<T>, idOf: (item: T) => string): T[] {
  const before = (item: T) => removals.get(idOf(item))?.before ?? []
  const all = [...items]
  for (const item of leavingOf(items, removals, idOf).sort((a, b) => before(a).length - before(b).length)) {
    all.splice(all.findLastIndex((one) => before(item).includes(idOf(one))) + 1, 0, item)
  }
  return all
}

export function swipeData<T>(id: string, { swiped, removals, leaving, grab, swipe, remove }: { swiped: string | null; removals: Removals<T>; leaving: boolean } & SwipeActions): SwipeData {
  const removal = removals.get(id)
  return {
    id,
    swiped: swiped === id,
    busy: removal?.busy ?? false,
    leaving,
    error: removal?.error ?? '',
    grab: () => grab(id),
    swipe: (to) => swipe(id, to),
    remove: () => remove(id),
  }
}

export function useSwipes<T>({ items, idOf, onOpen, onRemove }: {
  items: T[]
  idOf: (item: T) => string
  onOpen: (id: string) => void
  onRemove: (item: T) => Promise<{ ok: true } | { ok: false; error: string }>
}) {
  const [swiped, setSwiped] = useState<string | null>(null)
  const [removals, setRemovals] = useState<Removals<T>>(() => new Map())
  const leaving = leavingOf(items, removals, idOf).map(idOf).join('\n')
  const left = useRef('')
  const latest = useRef({ swiped, removals, items, onOpen, onRemove })
  latest.current = { swiped, removals, items, onOpen, onRemove }

  if (swiped && !items.some((item) => idOf(item) === swiped)) setSwiped(null)
  const settled = settledRemovals(items, removals, idOf)
  if (settled !== removals) setRemovals(settled)

  const mark = (id: string, state: Removal<T> | null) =>
    setRemovals((known) => new Map([...known].filter(([one]) => one !== id).concat(state ? [[id, state]] : [])))
  const forget = (id: string) => {
    if (latest.current.removals.get(id)?.error) mark(id, null)
  }
  const open = (id: string) => {
    setSwiped(null)
    if (latest.current.swiped) return
    forget(id)
    latest.current.onOpen(id)
  }
  const grab = (id: string) => setSwiped((known) => (known === id ? known : null))
  const swipe = (id: string, to: boolean) => {
    setSwiped((known) => (to ? id : known === id ? null : known))
    if (to) forget(id)
  }
  const remove = (id: string) => {
    const { items: all, removals: known, onRemove: run } = latest.current
    const at = all.findIndex((item) => idOf(item) === id)
    const item = all[at]
    if (!item || known.get(id)?.busy) return
    const ending = { busy: true, error: '', item, before: all.slice(0, at).map(idOf) }
    mark(id, ending)
    void run(item).then((result) => {
      BDChrome.haptic(result.ok ? 'success' : 'warning')
      if (result.ok) {
        setTimeout(() => {
          if (latest.current.removals.get(id)?.item !== item) return
          mark(id, null)
          setSwiped((now) => (now === id ? null : now))
        }, DROP_MS)
        return
      }
      mark(id, { busy: false, error: result.error })
      setSwiped((now) => (now === id ? null : now))
    })
  }

  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => setRemovals((known) => new Map([...known].filter(([id]) => !leaving.split('\n').includes(id)))), LEAVE_MS)
    return () => clearTimeout(timer)
  }, [leaving])

  const closes = () => {
    const closing = left.current !== '' && left.current !== leaving && !BDChrome.reduceMotion()
    left.current = leaving
    return closing
  }

  return { swiped, removals, open, grab, swipe, remove, closes }
}

export const cornersOf = (first: boolean, last: boolean) => ({
  cornerRadius: first || last ? radius.card : 0,
  maskedCorners: first === last ? undefined : first ? ['topLeft' as const, 'topRight' as const] : ['bottomLeft' as const, 'bottomRight' as const],
})

export function Outline({ first, last }: { first: boolean; last: boolean }) {
  return (
    <View
      isUserInteractionEnabled={false}
      style={{ borderColor: color.line, cornerRadius: radius.card }}
      layout={{ position: 'absolute', left: 0, right: 0, top: first ? 0 : -radius.card, bottom: last ? 0 : -radius.card, borderWidth: 1 }}
    />
  )
}

function WaitDots({ tint }: { tint: string }) {
  const dots = useRef<(ViewRef | null)[]>([])
  const [still] = useState(() => BDChrome.reduceMotion())
  useEffect(() => {
    if (still) return
    const began = Date.now()
    let frame = 0
    const step = () => {
      dots.current.forEach((dot, i) => {
        if (!dot) return
        const lift = dotLift(Date.now() - began - i * DOT_DELAY)
        dot.opacity = DOT_REST + (1 - DOT_REST) * lift
        dot.setTranslation(0, -2 * lift, 0)
      })
      frame = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(frame)
  }, [still])
  return (
    <View layout={{ flexDirection: 'row', gap: space.xs }}>
      {DOTS.map((i) => (
        <View key={i} ref={(dot) => { dots.current[i] = dot }} style={{ background: tint, cornerRadius: 2.5, opacity: still ? 1 : DOT_REST }} layout={{ width: 5, height: 5 }} />
      ))}
    </View>
  )
}

export function SwipeRow({ action: word, title, live, first, last, id, swiped, busy, leaving, grab, swipe, remove, children }: SwipeData & {
  action: string
  title: string
  live: boolean
  first: boolean
  last: boolean
  children: ReactNode
}) {
  const row = useRef<ViewRef>(null)
  const action = useRef<ViewRef>(null)
  const placed = useRef<string | null>(null)
  const start = useRef(0)
  const goal = useRef<number | null>(null)
  const spring = useRef<ReturnType<ViewSpec['animateSpring']> | null>(null)
  const pan = useMemo(() => new PanGestureRecognizer(), [])
  const place = (x: number) => {
    row.current?.setTranslation(x, 0, 0)
    action.current?.setTranslation(ACTION_WIDTH + x, 0, 0)
  }
  const jump = (x: number) => {
    spring.current?.stopAnimation(true)
    spring.current = null
    place(x)
  }
  const settle = (x: number) => {
    goal.current = x
    if (BDChrome.reduceMotion() || !row.current) {
      jump(x)
      return
    }
    spring.current?.stopAnimation(true)
    spring.current = row.current.animateSpring(motion.spring, 1, () => place(x))
    spring.current.startAnimation()
  }
  pan.gestureRecognizerShouldBegin = (_, view) => {
    const { x, y } = pan.velocity(view)
    return Math.abs(x) > Math.abs(y) && !leaving && (swiped || (live && x < 0))
  }
  pan.onPan = ({ state }, view) => {
    if (state === GestureRecognizerState.Began) {
      start.current = swiped ? -ACTION_WIDTH : 0
      grab()
    }
    const offset = swipeOffset(start.current, pan.translation(view).x)
    if (state === GestureRecognizerState.Began || state === GestureRecognizerState.Changed) {
      goal.current = null
      jump(offset)
      return
    }
    const open = state === GestureRecognizerState.Ended ? staysOpen(offset, pan.velocity(view).x) : swiped
    settle(open ? -ACTION_WIDTH : 0)
    if (open === swiped) return
    if (open) BDChrome.haptic('light')
    swipe(open)
  }
  useLayoutEffect(() => {
    const x = swiped ? -ACTION_WIDTH : 0
    const same = placed.current === id
    placed.current = id
    if (!same) {
      goal.current = x
      jump(x)
      return
    }
    // The list commits its rows with animations off, so a spring started here would end at once.
    const timer = setTimeout(() => {
      if (leaving) settle(-(row.current?.getFrameInWindow().width ?? 0) - ACTION_WIDTH)
      else if (goal.current !== null && goal.current !== x) settle(x)
    })
    return () => clearTimeout(timer)
  }, [id, swiped, leaving])
  return (
    <View gestureRecognizers={[pan]} layout={{ paddingHorizontal: space.md }}>
      <View style={{ background: color.surface, ...cornersOf(first, last) }} layout={{ overflow: 'hidden' }}>
        <View ref={action} layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, width: ACTION_WIDTH }}>
          <Accessible label={`${word} ${title}`} role="button" hidden={!swiped} disabled={busy} layout={{ flex: 1 }}>
            <Press onTap={swiped && !busy ? remove : undefined} layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              {busy ? <WaitDots tint={color.cyan} /> : <Text {...type.rowTitle} color={color.red} numberOfLines={1} iosRenderer="core-text">{word}</Text>}
              <View style={{ background: color.line }} layout={{ position: 'absolute', left: 0, top: space.md, bottom: space.md, width: 1 }} />
              {!last && <View style={{ background: color.line }} layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 }} />}
            </Press>
          </Accessible>
        </View>
        <View ref={row}>
          {children}
        </View>
        <Outline first={first} last={last} />
      </View>
    </View>
  )
}
