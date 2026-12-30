import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import type { IconName } from './icons'
import { Group, GroupRow } from './kit'
import { color, space, type } from './theme'

export type LinkAction = { label: string; icon: IconName; onPress: () => void }

export function LinkMenu({ address, actions }: { address: string; actions: LinkAction[] }) {
  return (
    <View style={{ background: color.bg2 }} layout={{ flex: 1, paddingTop: space.md }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ padding: space.md, gap: space.md }}>
          <Text {...type.sub} color={color.muted} numberOfLines={4} layout={{ paddingHorizontal: space.sm }}>{address}</Text>
          <Group>
            {actions.map(({ label, icon, onPress }) => <GroupRow key={label} label={label} icon={icon} onPress={onPress} />)}
          </Group>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
