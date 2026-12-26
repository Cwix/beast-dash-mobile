import { useState, useSyncExternalStore } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import type { Connection, Server } from '../core/contract'
import { dashboardUrl } from '../core/newchat'
import type { PushController } from '../core/push'
import { Tap } from './Attachments'
import { openLink } from './rows/actions'
import { color } from './theme'

const PRIVACY_URL: string = ''

export function Settings({ server, connection, appVersion, push, disconnect, onLeaveDemo }: {
  server: Server
  connection: Connection
  appVersion: string
  push: Pick<PushController, 'enable' | 'disable' | 'status' | 'subscribe'>
  disconnect: () => Promise<void>
  onLeaveDemo?: () => void
}) {
  const state = useSyncExternalStore(connection.subscribe, connection.state)
  const notifications = useSyncExternalStore(push.subscribe, push.status)
  const on = notifications.state === 'on'
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1, padding: 12, gap: 8 }}>
      <Text color={color.text} fontSize={18} numberOfLines={1}>{state?.settings.serverName || server.name}</Text>
      <Text color={color.dim} fontSize={13}>
        {[`App ${appVersion}`, state?.host.version && `Server ${state.host.version}`].filter(Boolean).join(' · ')}
      </Text>
      {onLeaveDemo ? (
        <Tap label="Leave demo" onPress={onLeaveDemo} />
      ) : (
        <Tap label={on ? 'Turn notifications off' : 'Turn notifications on'} onPress={run(() => (on ? push.disable() : push.enable()))} />
      )}
      {(notifications.state === 'denied' || notifications.state === 'unavailable' || notifications.state === 'failed') && (
        <Text color={color.dim} fontSize={13}>{notifications.message}</Text>
      )}
      {!onLeaveDemo && <Tap label="Open the web dashboard" onPress={() => openLink(dashboardUrl(server))} />}
      {PRIVACY_URL !== '' && <Tap label="Privacy policy" onPress={() => openLink(PRIVACY_URL)} />}
      {asking ? (
        <View layout={{ gap: 8 }}>
          <Text color={color.text} fontSize={14}>
            Disconnect this phone? Saved chats, drafts and unconfirmed messages are deleted, so unsent text is lost.
          </Text>
          <Tap label={busy ? 'Disconnecting…' : 'Delete and disconnect'} color={color.red} onPress={run(disconnect)} />
          <Tap label="Cancel" color={color.dim} onPress={() => setAsking(false)} />
        </View>
      ) : (
        !onLeaveDemo && <Tap label="Disconnect" color={color.red} onPress={() => setAsking(true)} />
      )}
      {error !== null && <Text color={color.red} fontSize={13}>{error}</Text>}
    </View>
  )
}
