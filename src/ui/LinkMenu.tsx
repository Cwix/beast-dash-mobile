import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import type { Pull } from '../core/contract'
import SHARED_CHAT from '../core/shared-chat.cjs'
import type { IconName } from './icons'
import { Group, GroupRow } from './kit'
import { pullColor } from './pulls'
import { color, radius, space, type } from './theme'

export type LinkAction = { label: string; icon: IconName; value?: string; disabled?: boolean; onPress: () => void }

function PullCard({ pull }: { pull: Pull }) {
  const card = SHARED_CHAT.pullCard(pull)!
  return (
    <View style={{ background: color.surface, borderColor: color.line, cornerRadius: radius.card }} layout={{ borderWidth: 1, padding: space.md, gap: space.xs }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text {...type.sub} color={color.muted} numberOfLines={1} layout={{ flex: 1 }}>{card.where}</Text>
        <Text {...type.sub} fontWeight="bold" color={pullColor[pull.state]} numberOfLines={1}>{card.label}</Text>
      </View>
      <Text {...type.body} fontWeight="bold" color={color.text} numberOfLines={4}>{card.title}</Text>
      {card.by ? <Text {...type.sub} color={color.muted} numberOfLines={1}>{card.by}</Text> : null}
    </View>
  )
}

export function LinkMenu({ address, actions, pull, problem }: { address: string; actions: LinkAction[]; pull?: Pull; problem?: string }) {
  return (
    <View style={{ background: color.bg2 }} layout={{ flex: 1, paddingTop: space.md }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ padding: space.md, gap: space.md }}>
          {pull ? <PullCard pull={pull} /> : null}
          <Text {...type.sub} color={color.muted} numberOfLines={4} layout={{ paddingHorizontal: space.sm }}>{SHARED_CHAT.visibleText(address)}</Text>
          <Group>
            {actions.map(({ label, ...action }) => <GroupRow key={label} label={label} {...action} />)}
          </Group>
          {problem ? <Text {...type.sub} color={color.red} layout={{ paddingHorizontal: space.sm }}>{problem}</Text> : null}
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
