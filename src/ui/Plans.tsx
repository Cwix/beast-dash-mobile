import { useMemo } from 'react'
import { Accessible, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { TapGestureRecognizer, Text, View } from 'nitro-ui-renderer'
import type { PlanSummary } from '../core/contract'
import { PillButton, useRowFill } from './kit'
import { weight } from './rows/tokens'
import { color, radius, space, type } from './theme'

export type PlanData = {
  title: string
  line: string
  count: string
  pct: number
  tint: string
  asks: boolean
  first: boolean
  last: boolean
  open: () => void
}

export const isFinished = (plan: PlanSummary): boolean => Boolean(plan.finished) || Boolean(plan.complete) || (plan.status !== null && plan.status !== 'active')

export const isRunning = (plan: PlanSummary): boolean => !isFinished(plan) && plan.now !== null

export const planTitle = (plan: PlanSummary): string => plan.title ?? plan.topic ?? plan.id

export const planOf = (plans: PlanSummary[] | null, session: string): PlanSummary | undefined => plans?.find((plan) => !plan.archived && plan.sessions.includes(session))

export function planData(plan: PlanSummary, { open, first, last }: { open: (id: string) => void; first: boolean; last: boolean }): PlanData {
  const done = isFinished(plan)
  const asks = plan.waiting.length > 0
  const doing = done ? 'finished' : plan.now ? `now ${plan.now.id}` : asks ? 'waiting on you' : 'waiting'
  const phase = plan.phase && !done ? `Phase ${plan.phase.n} of ${plan.phase.of}` : ''
  return {
    title: planTitle(plan),
    line: [phase, doing].filter(Boolean).join(' · '),
    count: `${plan.done}/${plan.total}`,
    pct: plan.pct,
    tint: asks ? color.amber : done ? color.green : color.cyan,
    asks,
    first,
    last,
    open: () => open(plan.id),
  }
}

export function PlanRow({ title, line, count, asks, first, last, open }: PlanData) {
  const tap = useMemo(() => new TapGestureRecognizer(), [])
  const { fill, holds } = useRowFill()
  tap.onTap = () => open()
  const corners = {
    cornerRadius: first || last ? radius.card : 0,
    maskedCorners: first === last ? undefined : first ? ['topLeft' as const, 'topRight' as const] : ['bottomLeft' as const, 'bottomRight' as const],
  }
  return (
    <View layout={{ paddingHorizontal: space.md }}>
      <Accessible label={[title, line, `${count} tasks done`, asks ? 'a question waits' : null].filter(Boolean).join(', ')} role="button" ripple={color.ripple} style={corners}>
        <View gestureRecognizers={[tap, ...holds]} style={{ background: fill ?? color.surface, ...corners }} layout={{ overflow: 'hidden' }}>
          <View
            isUserInteractionEnabled={false}
            style={{ borderColor: color.line, cornerRadius: radius.card }}
            layout={{ position: 'absolute', left: 0, right: 0, top: first ? 0 : -radius.card, bottom: last ? 0 : -radius.card, borderWidth: 1 }}
          />
          <View layout={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: space.sm, gap: 2 }}>
            <Text {...type.body} color={color.text} numberOfLines={1} iosRenderer="core-text">{title}</Text>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Text {...type.sub} color={asks ? color.amber : color.dim} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{line}</Text>
              <RichText runs={[{ text: count, code: true }]} size={type.monoSm.fontSize} lineHeight={type.monoSm.lineHeight} color={color.dim} isUserInteractionEnabled={false} />
            </View>
          </View>
          {!last && <View style={{ background: color.line }} layout={{ position: 'absolute', left: 14, right: 0, bottom: 0, height: 1 }} />}
        </View>
      </Accessible>
    </View>
  )
}

export type NoticeData = { words: string; busy?: boolean; retry?: () => void }

export function Notice({ words, busy, retry }: NoticeData) {
  return (
    <View layout={{ paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.md, alignItems: 'flex-start' }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {busy && <Spinner color={color.dim} size={20} lineWidth={2} animating />}
        <Text {...type.body} fontWeight={weight('regular')} color={color.dim} layout={{ flexShrink: 1 }}>{words}</Text>
      </View>
      {retry && <PillButton title="Try again" kind="secondary" size={44} onPress={retry} />}
    </View>
  )
}
