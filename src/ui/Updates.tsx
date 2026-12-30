import { useSyncExternalStore } from 'react'
import { Accessible } from 'app-bdchrome'
import { Platform } from 'nitro-ui-core'
import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import type { Updates as UpdatesModel, UpdateStatus } from '../core/updates'
import type { Routes } from './App'
import { Group, GroupRow, IconButton, PillButton, TITLE_INSET, TopItems } from './kit'
import { openStore } from './rows/actions'
import { color, radius, space, type } from './theme'

const store = Platform.OS === 'ios'
  ? { name: 'TestFlight', url: 'itms-beta://beta.itunes.apple.com/v1/app/6850575233' }
  : { name: 'Google Play', url: 'https://play.google.com/store/apps/details?id=com.milanblaz.beastdash' }

const words: Record<UpdateStatus['kind'], { short?: string; title: string; text: string }> = {
  unknown: { title: 'Not checked yet', text: 'The app checks for updates when it connects to your dashboard.' },
  checking: { short: 'Checking…', title: 'Checking for updates…', text: 'Asking your dashboard for the newest version.' },
  current: { short: 'Up to date', title: 'The app is up to date', text: 'You have the newest version your dashboard knows.' },
  downloading: { short: 'Downloading…', title: 'Downloading the update…', text: 'It comes from your own dashboard. You can keep using the app.' },
  ready: { short: 'Ready', title: 'An update is ready', text: 'Restart to use it now, or it starts by itself the next time you open the app from the beginning.' },
  store: { short: 'New version', title: `Update in ${store.name}`, text: `This version changes the app itself, so your dashboard cannot send it. Install it from ${store.name}.` },
  insecure: { short: 'Needs https', title: 'An update is waiting', text: 'Updates only come over a secure connection. Pair this phone again with the https address of your dashboard.' },
  undone: { short: 'Not installed', title: 'The update did not start', text: 'The app went back to the version that works. The next update comes by itself.' },
  unnamed: { title: 'No updates from this dashboard', text: 'Update your dashboard, then check again.' },
  failed: { short: 'Try again', title: 'The check did not work', text: 'Your dashboard did not answer, or it is still downloading the update. Try again in a few minutes.' },
}

export const updateWords = ({ kind }: UpdateStatus) => words[kind]

export function Updates({ updates, appVersion, onCheck }: { updates: UpdatesModel; appVersion: string; onCheck: () => void }) {
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const safe = useSafeAreaInsets()
  const status = useSyncExternalStore(updates.subscribe, updates.status)
  const { title, text } = updateWords(status)
  const busy = status.kind === 'checking' || status.kind === 'downloading'

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1 }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: safe.top + TITLE_INSET, paddingLeft: safe.left + space.md, paddingRight: safe.right + space.md, paddingBottom: safe.bottom + space.xl }}>
          <Accessible label="Updates" role="header">
            <Text {...type.display} color={color.text} layout={{ paddingHorizontal: space.xs, paddingBottom: space.lg }}>Updates</Text>
          </Accessible>
          <View layout={{ gap: space.md }}>
            <View style={{ background: color.surface, borderColor: color.line, cornerRadius: radius.card }} layout={{ borderWidth: 1, padding: space.lg, gap: space.lg }}>
              <View layout={{ gap: space.xs }}>
                <Text {...type.headline} color={color.text}>{title}</Text>
                <Text {...type.callout} color={color.muted}>{text}</Text>
              </View>
              {status.kind === 'ready' && <PillButton title="Restart now" kind="primary" onPress={updates.restart} />}
              {status.kind === 'store' && <PillButton title={`Open ${store.name}`} kind="primary" onPress={() => openStore(store.url)} />}
              {status.kind !== 'ready' && <PillButton title="Check again" kind="secondary" busy={busy && (status.kind === 'checking' ? 'Checking…' : 'Downloading…')} onPress={onCheck} />}
            </View>
            <Group>
              <GroupRow label="This phone" value={`${appVersion} (${updates.build})`} />
              {status.latest !== null && <GroupRow label={status.kind === 'store' ? `Newest in ${store.name}` : 'Newest version'} value={`${status.latest}`} />}
              <GroupRow label="What's new" icon="read" chevron onPress={() => navigation.navigate('WhatsNew')} />
            </Group>
          </View>
        </ScrollViewContent>
      </ScrollView>
      <TopItems>
        <IconButton icon="back" label="Back" onPress={() => navigation.goBack()} />
      </TopItems>
    </View>
  )
}
