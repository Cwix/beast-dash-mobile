import { useEffect } from 'react'
import { Accessible } from 'app-bdchrome'
import { useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { RELEASES, type News } from '../core/news'
import { IconButton, SectionLabel, TITLE_INSET, TopItems } from './kit'
import { weight } from './rows/tokens'
import { color, radius, space, type } from './theme'

export function WhatsNew({ news }: { news: News }) {
  const navigation = useNavigation()
  const safe = useSafeAreaInsets()

  useEffect(news.read, [news])

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1 }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: safe.top + TITLE_INSET, paddingLeft: safe.left + space.md, paddingRight: safe.right + space.md, paddingBottom: safe.bottom + space.xl }}>
          <Accessible label="What's new" role="header">
            <Text {...type.display} color={color.text} layout={{ paddingHorizontal: space.xs }}>What's new</Text>
          </Accessible>
          {RELEASES.map(({ build, date, items }) => (
            <View key={build}>
              <SectionLabel title={`${date} · ${build}`} inset={space.xs} />
              <View style={{ background: color.surface, borderColor: color.line, cornerRadius: radius.card }} layout={{ borderWidth: 1, padding: space.lg, gap: space.lg }}>
                {items.map(({ title, text }) => (
                  <View key={title} layout={{ gap: space.xs }}>
                    <Text {...type.rowTitle} fontWeight={weight('semibold')} color={color.text}>{title}</Text>
                    <Text {...type.callout} color={color.muted}>{text}</Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
        </ScrollViewContent>
      </ScrollView>
      <TopItems screen="other">
        <IconButton icon="back" label="Back" onPress={() => navigation.goBack()} />
      </TopItems>
    </View>
  )
}
