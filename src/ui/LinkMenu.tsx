import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import type { IconName } from './icons'
import { Group, GroupRow } from './kit'
import { color, space, type } from './theme'

export type LinkAction = { label: string; icon: IconName; value?: string; disabled?: boolean; onPress: () => void }

export function LinkMenu({ address, actions, problem }: { address: string; actions: LinkAction[]; problem?: string }) {
  return (
    <View style={{ background: color.bg2 }} layout={{ flex: 1, paddingTop: space.md }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ padding: space.md, gap: space.md }}>
          <Text {...type.sub} color={color.muted} numberOfLines={4} layout={{ paddingHorizontal: space.sm }}>{address}</Text>
          <Group>
            {actions.map(({ label, ...action }) => <GroupRow key={label} label={label} {...action} />)}
          </Group>
          {problem ? <Text {...type.sub} color={color.red} layout={{ paddingHorizontal: space.sm }}>{problem}</Text> : null}
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
