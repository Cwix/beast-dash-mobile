import { useState, useSyncExternalStore } from 'react'
import { Accessible } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import type { Connection, Ports, Server } from '../core/contract'
import { autoSends, setAutoSend } from '../core/dictation'
import { dashboardUrl, loginName } from '../core/newchat'
import { BUILD } from '../core/news'
import type { PushController } from '../core/push'
import { accountCards } from '../core/signin'
import type { Updates } from '../core/updates'
import type { Routes } from './App'
import { Group, GroupRow, IconButton, LinkState, PillButton, TITLE_INSET, TopItems } from './kit'
import { openLink, openPhoneSettings } from './rows/actions'
import { color, radius, space, type } from './theme'
import { updateWords } from './Updates'

const PRIVACY_URL = 'https://beastcode.farmablaz.com/privacy/'

export function Settings({ server, connection, kv, appVersion, push, updates, disconnect, onLeaveDemo }: {
  server: Server
  connection: Connection
  kv: Ports['kv']
  appVersion: string
  push: Pick<PushController, 'enable' | 'disable' | 'status' | 'subscribe'>
  updates: Updates
  disconnect: () => Promise<void>
  onLeaveDemo?: () => void
}) {
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const safe = useSafeAreaInsets()
  const state = useSyncExternalStore(connection.subscribe, connection.state)
  const link = useSyncExternalStore(connection.subscribe, connection.link)
  const savedAt = useSyncExternalStore(connection.subscribe, connection.savedAt)
  const notifications = useSyncExternalStore(push.subscribe, push.status)
  const update = useSyncExternalStore(updates.subscribe, updates.status)
  const on = notifications.state === 'on'
  const [sends, setSends] = useState(() => autoSends(kv))
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const logins = accountCards(state).filter((card) => card.kind !== 'retry')

  const run = (work: () => Promise<unknown>) => () => {
    if (busy) return
    setBusy(true)
    setError(null)
    work().then(
      () => setBusy(false),
      (failure: unknown) => {
        setBusy(false)
        setError(failure instanceof Error ? failure.message : 'That did not work')
      },
    )
  }

  const toggleSends = () => {
    setAutoSend(kv, !sends)
    setSends(!sends)
  }

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1 }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: safe.top + TITLE_INSET, paddingLeft: safe.left + space.md, paddingRight: safe.right + space.md, paddingBottom: space.xl }}>
          <Accessible label="Settings" role="header">
            <Text {...type.display} color={color.text} layout={{ paddingHorizontal: space.xs, paddingBottom: space.lg }}>Settings</Text>
          </Accessible>
          <View layout={{ gap: space.md }}>
            <View style={{ background: color.surface, borderColor: color.line, cornerRadius: radius.card }} layout={{ borderWidth: 1, padding: space.lg, gap: space.xs }}>
              <Text {...type.headline} color={color.text} numberOfLines={1} iosRenderer="core-text">{state?.settings.serverName || server.name}</Text>
              <RichText runs={[{ text: server.url, code: true }]} size={type.mono.fontSize} lineHeight={type.mono.lineHeight} color={color.muted} />
              <Text {...type.sub} color={color.dim}>
                {[`App ${appVersion} (${BUILD})`, state?.host.version && `Server ${state.host.version}`].filter(Boolean).join(' · ')}
              </Text>
              <LinkState link={link} savedAt={savedAt} />
            </View>
            {logins.length > 0 && (
              <Group>
                {logins.map(({ account, kind }) => (
                  <GroupRow key={account} label={`${loginName(state!, account)} ${kind === 'open' ? 'sign-in is open' : 'login expired'}`} icon="key" chevron onPress={() => navigation.navigate('SignIn', { account })} />
                ))}
              </Group>
            )}
            <Group>
              {onLeaveDemo ? (
                <GroupRow label="Leave demo" icon="x" onPress={onLeaveDemo} />
              ) : (
                <GroupRow label={on ? 'Turn notifications off' : 'Turn notifications on'} icon={on ? 'bell-off' : 'bell'} onPress={run(() => (on ? push.disable() : push.enable()))} />
              )}
              {notifications.state === 'denied' && <GroupRow label="Open phone settings" icon="ext" onPress={openPhoneSettings} />}
              {!onLeaveDemo && <GroupRow label={sends ? 'Turn auto-send after dictation off' : 'Turn auto-send after dictation on'} icon="mic" onPress={toggleSends} />}
              {!onLeaveDemo && <GroupRow label="Open the web dashboard" icon="ext" onPress={() => openLink(dashboardUrl(server))} />}
              {!onLeaveDemo && <GroupRow label="Updates" icon="download" value={updateWords(update).short} chevron onPress={() => navigation.navigate('Updates')} />}
              <GroupRow label="What's new" icon="read" chevron onPress={() => navigation.navigate('WhatsNew')} />
              <GroupRow label="Privacy policy" icon="lock" onPress={() => openLink(PRIVACY_URL)} />
            </Group>
            {(notifications.state === 'denied' || notifications.state === 'unavailable' || notifications.state === 'failed') && (
              <Text {...type.sub} color={color.amber} layout={{ paddingHorizontal: space.xs }}>{notifications.message}</Text>
            )}
            {asking ? (
              <View layout={{ gap: 10 }}>
                <Text {...type.callout} color={color.text} layout={{ paddingHorizontal: space.xs }}>
                  Disconnect this phone? Saved chats, drafts and unconfirmed messages are deleted, so unsent text is lost.
                </Text>
                <PillButton title="Cancel" kind="secondary" onPress={() => setAsking(false)} />
                <PillButton title="Delete and disconnect" kind="danger" busy={busy && 'Disconnecting…'} onPress={run(disconnect)} />
              </View>
            ) : (
              !onLeaveDemo && (
                <Group>
                  <GroupRow label="Disconnect" icon="power" danger onPress={() => setAsking(true)} />
                </Group>
              )
            )}
            {error !== null && <Text {...type.sub} color={color.red} layout={{ paddingHorizontal: space.xs }}>{error}</Text>}
          </View>
        </ScrollViewContent>
      </ScrollView>
      <TopItems>
        <IconButton icon="back" label="Back" onPress={() => navigation.goBack()} />
      </TopItems>
    </View>
  )
}
