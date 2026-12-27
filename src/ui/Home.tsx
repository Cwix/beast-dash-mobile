import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Accessible, BDChrome } from 'app-bdchrome'
import { useIsFocused } from '@react-navigation/core'
import { Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import type { Connection, KeyValue, Server } from '../core/contract'
import type { Plans as PlanStore } from '../core/plans'
import { Chats } from './Chats'
import { BottomFade, DemoMark, Float, Icon, IconButton, LiveCapsule, NextCapsule, TopItems } from './kit'
import type { IconName } from './icons'
import { nextWaiting } from './next'
import { Overview, OverviewShown } from './Overview'
import { Plans } from './Plans'
import { Press } from './rows/parts'
import { weight } from './rows/tokens'
import { color, radius, space, type } from './theme'

const FAB = 56
const TAB_KEY = 'home.tab'

const tabs = [
  { key: 'overview', label: 'Overview', icon: 'gauge' },
  { key: 'chats', label: 'Chats', icon: 'chat' },
  { key: 'plans', label: 'Plans', icon: 'plan' },
] as const

export type HomeTab = (typeof tabs)[number]['key']

function TabItem({ label, icon, selected, count, spoken, onPress }: { label: string; icon: IconName; selected: boolean; count: number; spoken: string; onPress: () => void }) {
  return (
    <Accessible label={count > 0 ? `${label}, ${count} ${spoken}` : label} role="button" selected={selected} ripple={color.ripple} style={{ cornerRadius: radius.pill }}>
      <Press
        onTap={onPress}
        style={{ background: selected ? color.panel2 : undefined, cornerRadius: radius.pill }}
        layout={{ minWidth: 70, minHeight: 48, paddingHorizontal: space.sm, alignItems: 'center', justifyContent: 'center', gap: 2 }}
      >
        <View>
          <Icon name={icon} size={20} color={selected ? color.text : color.dim} />
          {count > 0 && (
            <View style={{ background: color.amber, cornerRadius: radius.pill }} layout={{ position: 'absolute', top: -5, left: 13, minWidth: 16, minHeight: 16, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' }}>
              <Text fontSize={11} fontWeight={weight('bold')} color={color.onAmber}>{String(count)}</Text>
            </View>
          )}
        </View>
        <Text {...type.monoXs} fontWeight={weight('semibold')} color={selected ? color.text : color.dim} numberOfLines={1} iosRenderer="core-text" textAlign="center" layout={{ alignSelf: 'stretch' }}>{label}</Text>
      </Press>
    </Accessible>
  )
}

export function Home({ connection, plans, kv, server, onOpen, onNewChat, onSettings, onPlan, onBackTo, onLeaveDemo }: {
  connection: Connection
  plans: PlanStore
  kv: KeyValue
  server: Server
  onOpen: (name: string) => void
  onNewChat: () => void
  onSettings: () => void
  onPlan: (id: string) => void
  onBackTo: (back: (() => void) | undefined) => void
  onLeaveDemo?: () => void
}) {
  const safe = useSafeAreaInsets()
  const focused = useIsFocused()
  const state = useSyncExternalStore(connection.subscribe, connection.state)
  const sessions = useSyncExternalStore(connection.subscribe, connection.sessions)
  const link = useSyncExternalStore(connection.subscribe, connection.link)
  const savedAt = useSyncExternalStore(connection.subscribe, connection.savedAt)
  const list = useSyncExternalStore(plans.subscribe, plans.list)
  const [tab, setTab] = useState<HomeTab>(() => tabs.find((one) => one.key === kv.get(TAB_KEY))?.key ?? 'overview')
  const [seen, setSeen] = useState<ReadonlySet<HomeTab>>(() => new Set([tab]))

  const show = (next: HomeTab) => {
    kv.set(TAB_KEY, next)
    setSeen((known) => (known.has(next) ? known : new Set([...known, next])))
    setTab(next)
  }

  useEffect(() => {
    onBackTo(tab === 'overview' ? undefined : () => show('overview'))
  }, [tab])

  const waiting = nextWaiting(sessions, state?.projects ?? [])
  const questions = list?.reduce((sum, plan) => sum + plan.waiting.length, 0) ?? 0
  const counts: Record<HomeTab, number> = { overview: 0, chats: link === 'live' ? waiting.count : 0, plans: questions }

  const content: Record<HomeTab, () => ReactNode> = {
    overview: () => (
      <OverviewShown.Provider value={focused && tab === 'overview'}>
        <Overview connection={connection} plans={plans} server={server} onOpen={onOpen} onPlan={onPlan} onAllChats={() => show('chats')} />
      </OverviewShown.Provider>
    ),
    chats: () => <Chats connection={connection} server={server} onOpen={onOpen} />,
    plans: () => <Plans connection={connection} plans={plans} server={server} onOpen={onPlan} />,
  }

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1 }}>
      {tabs.filter((one) => seen.has(one.key)).map((one) => (
        <View
          key={one.key}
          isUserInteractionEnabled={one.key === tab}
          style={{ opacity: one.key === tab ? 1 : 0 }}
          layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
        >
          {content[one.key]()}
        </View>
      ))}
      <TopItems screen="other">
        {onLeaveDemo ? <DemoMark onLeave={onLeaveDemo} /> : <LiveCapsule link={link} savedAt={savedAt} mark />}
        <View layout={{ flex: 1 }} />
        <NextCapsule
          count={counts.chats}
          word="waiting"
          onPress={() => {
            BDChrome.haptic('light')
            if (waiting.name !== null) onOpen(waiting.name)
          }}
        />
        <IconButton icon="sliders" label="Settings" onPress={onSettings} />
      </TopItems>
      <BottomFade />
      <View layout={{ position: 'absolute', left: safe.left + space.md, bottom: safe.bottom + space.md }}>
        <Float shape="dock" layout={{ padding: space.xs, gap: 2 }}>
          {tabs.map((one) => (
            <TabItem
              key={one.key}
              label={one.label}
              icon={one.icon}
              selected={one.key === tab}
              count={counts[one.key]}
              spoken={one.key === 'plans' ? (counts.plans === 1 ? 'open question' : 'open questions') : 'waiting'}
              onPress={() => {
                BDChrome.haptic('light')
                show(one.key)
              }}
            />
          ))}
        </Float>
      </View>
      <View layout={{ position: 'absolute', right: safe.right + space.md, bottom: safe.bottom + space.md }}>
        <Accessible label="New chat" role="button" ripple={color.ripple} style={{ cornerRadius: radius.sheet }}>
          <Float shape="dock" onPress={onNewChat} layout={{ width: FAB, height: FAB }}>
            <Icon name="plus" size={24} color={color.text} />
          </Float>
        </Accessible>
      </View>
    </View>
  )
}
