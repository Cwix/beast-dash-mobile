import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Accessible, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { List, ListDataSource, TapGestureRecognizer, Text, useSafeAreaInsets, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import type { Connection, PlanSummary, Server } from '../core/contract'
import { DEMO_SERVER } from '../core/demo'
import { dashboardUrl } from '../core/newchat'
import type { Plans as PlanStore } from '../core/plans'
import { bannerOf } from './Chats'
import { Banner, PillButton, SectionLabel, TITLE_INSET, useRowFill } from './kit'
import { Bar } from './Meter'
import { openLink } from './rows/actions'
import { weight } from './rows/tokens'
import { color, radius, space, type } from './theme'

const BOTTOM_INSET = 150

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

export function PlanRow({ title, line, count, pct, tint, asks, first, last, open }: PlanData) {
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
          <View layout={{ paddingHorizontal: 14, paddingVertical: space.md, gap: 6 }}>
            <Text {...type.rowTitle} color={color.text} numberOfLines={2}>{title}</Text>
            <Text {...type.sub} color={asks ? color.amber : color.dim} numberOfLines={1} iosRenderer="core-text">{line}</Text>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View layout={{ flex: 1 }}>
                <Bar pct={pct} tint={tint} />
              </View>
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

type Items = {
  banner: { words: string; retry: () => void; browser?: () => void }
  title: Record<string, never>
  notice: NoticeData
  section: { title: string }
  plan: PlanData
}

const renderers: ListRenderers<Items> = {
  banner: ({ item }) => <Banner words={item.data.words} onRetry={item.data.retry} onBrowser={item.data.browser} />,
  title: () => (
    <Accessible label="Plans" role="header">
      <View layout={{ paddingHorizontal: space.lg }}>
        <Text {...type.display} color={color.text}>Plans</Text>
      </View>
    </Accessible>
  ),
  notice: ({ item }) => <Notice {...item.data} />,
  section: ({ item }) => <SectionLabel title={item.data.title} />,
  plan: ({ item }) => <PlanRow {...item.data} />,
}

const same = (before: { data: object }, after: { data: object }) => JSON.stringify(before.data) === JSON.stringify(after.data)

const createSource = () =>
  new ListDataSource<Items>({
    isContentEqualByType: { banner: same, title: same, notice: same, section: same, plan: same },
  })

export function planItems({ plans, error, live, open, retry }: {
  plans: PlanSummary[] | null
  error: string | null
  live: boolean
  open: (id: string) => void
  retry: () => void
}): ListItem<Items>[] {
  const items: ListItem<Items>[] = [{ type: 'title', key: 'title', data: {} }]
  if (error && live) items.push({ type: 'notice', key: 'error', data: { words: error, retry } })
  if (plans === null) {
    if (!live) items.push({ type: 'notice', key: 'offline', data: { words: 'No connection to the server' } })
    else if (!error) items.push({ type: 'notice', key: 'loading', data: { words: 'Loading the plans…', busy: true } })
    return items
  }
  if (plans.length === 0) items.push({ type: 'notice', key: 'empty', data: { words: 'No plans yet' } })
  const groups = [
    { title: 'Running', of: plans.filter(isRunning) },
    { title: 'Waiting', of: plans.filter((plan) => !isRunning(plan) && !isFinished(plan)) },
    { title: 'Finished', of: plans.filter(isFinished) },
  ]
  for (const group of groups) {
    if (group.of.length === 0) continue
    items.push({ type: 'section', key: `section:${group.title}`, data: { title: group.title } })
    group.of.forEach((plan, i) => items.push({ type: 'plan', key: plan.id, data: planData(plan, { open, first: i === 0, last: i === group.of.length - 1 }) }))
  }
  return items
}

export function Plans({ connection, plans, server, onOpen }: { connection: Connection; plans: PlanStore; server: Server; onOpen: (id: string) => void }) {
  const safe = useSafeAreaInsets()
  const link = useSyncExternalStore(connection.subscribe, connection.link)
  const list = useSyncExternalStore(plans.subscribe, plans.list)
  const error = useSyncExternalStore(plans.subscribe, () => plans.error())
  const [source] = useState(createSource)

  useLayoutEffect(() => {
    const banner = bannerOf(link, connection.retry, server.url === DEMO_SERVER.url ? undefined : () => openLink(dashboardUrl(server)))
    source.replaceData([
      ...(banner ? [{ type: 'banner' as const, key: 'banner', data: banner }] : []),
      ...planItems({ plans: list, error, live: link === 'live', open: onOpen, retry: () => void plans.refresh() }),
    ])
  })

  return (
    <List
      dataSource={source}
      renderers={renderers}
      contentPadding={{ top: safe.top + TITLE_INSET, bottom: BOTTOM_INSET, left: safe.left, right: safe.right }}
      layout={{ flex: 1 }}
    />
  )
}
