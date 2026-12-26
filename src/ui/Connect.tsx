import { useRef, useState } from 'react'
import { Accessible } from 'app-bdchrome'
import { Platform } from 'nitro-ui-core'
import { Image, Keyboard, ScrollView, ScrollViewContent, Text, useKeyboardInset, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import mark from '../assets/mark.png'
import { pair } from '../core/client'
import type { Ports, Server } from '../core/contract'
import { Field, PillButton } from './kit'
import { color, space, type } from './theme'

export function Connect({ ports, unpaired, known = '', onPaired, onRetry, onDemo }: {
  ports: Ports
  unpaired: boolean
  known?: string
  onPaired: (server: Server) => void
  onRetry: () => void
  onDemo?: () => void
}) {
  const safe = useSafeAreaInsets()
  const inset = useKeyboardInset()
  const address = useRef(known)
  const code = useRef('')
  const [filled, setFilled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const check = () => setFilled(address.current.trim() !== '' && code.current.trim() !== '')

  const connect = () => {
    if (busy) return
    Keyboard.dismiss()
    setBusy(true)
    setError(null)
    pair(ports, address.current, code.current, Platform.OS === 'ios' ? 'iPhone' : 'Android').then((result) => {
      setBusy(false)
      if ('error' in result) setError(result.message)
      else onPaired(result)
    })
  }

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1, paddingBottom: safe.bottom + inset }}>
      <View isUserInteractionEnabled={false} style={{ background: { type: 'linear-gradient', colors: [color.glow, color.bg] } }} layout={{ position: 'absolute', top: 0, left: 0, right: 0, height: 300 }} />
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: 120, paddingBottom: space.xl, paddingLeft: safe.left + space.xl, paddingRight: safe.right + space.xl }}>
          <View layout={{ alignSelf: 'flex-start' }}>
            <Accessible label="Beast Dash" role="image">
              <Image image={mark} resizeMode="cover" style={{ cornerRadius: 18 }} layout={{ width: 72, height: 72 }} />
            </Accessible>
          </View>
          <Accessible label="Connect to Beast Dash" role="header">
            <Text {...type.display} color={color.text} layout={{ marginTop: 28, maxWidth: type.display.fontSize * 7 }}>Connect to Beast Dash</Text>
          </Accessible>
          <Text {...type.body} color={unpaired ? color.amber : color.muted} layout={{ marginTop: 10, marginBottom: 28 }}>
            {unpaired ? 'This phone is no longer paired. Get a new code from the dashboard.' : 'Enter the address of your dashboard and a pairing code.'}
          </Text>
          <View layout={{ gap: 10 }}>
            <Field
              variant="connect"
              icon="globe"
              placeholder="Address"
              defaultValue={known}
              disabled={busy}
              onTextChanged={(text) => {
                address.current = text
                check()
              }}
            />
            <Field
              variant="connect"
              icon="key"
              placeholder="Pairing code"
              disabled={busy}
              onTextChanged={(text) => {
                code.current = text
                check()
              }}
            />
            {error !== null && <Text {...type.callout} color={color.red} layout={{ paddingHorizontal: space.xs }}>{error}</Text>}
          </View>
          <View layout={{ marginTop: 18, gap: 10 }}>
            <PillButton title="Connect" kind="primary" size={56} busy={busy && 'Connecting…'} disabled={!filled} onPress={connect} />
            {unpaired && <PillButton title="Try again" kind="ghost" onPress={onRetry} />}
            {onDemo && !busy && <PillButton title="Try the demo" kind="ghost" onPress={onDemo} />}
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
