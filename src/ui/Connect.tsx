import { useRef, useState } from 'react'
import { Platform } from 'nitro-ui-core'
import { Keyboard, TextInput, View } from 'nitro-ui-renderer'
import { pair } from '../core/client'
import type { Ports, Server } from '../core/contract'
import { KeyboardInset } from './KeyboardInset'
import { Button, Label, Press } from './rows/parts'
import { color, radius, size, space, TOUCH } from './theme'

export function Connect({ ports, unpaired, known = '', onPaired, onRetry, onDemo }: {
  ports: Ports
  unpaired: boolean
  known?: string
  onPaired: (server: Server) => void
  onRetry: () => void
  onDemo?: () => void
}) {
  const address = useRef(known)
  const code = useRef('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const connect = () => {
    if (busy) return
    Keyboard.dismiss()
    setBusy(true)
    setError(null)
    pair(ports, address.current.replace(/\s+/g, ''), code.current, Platform.OS === 'ios' ? 'iPhone' : 'Android').then((result) => {
      setBusy(false)
      if ('error' in result) setError(result.message)
      else onPaired(result)
    })
  }

  return (
    <KeyboardInset>
      <View layout={{ flex: 1, justifyContent: 'center', padding: space.lg, gap: space.md }}>
        <Label fontSize={size.xl} tint={color.text} weight="semibold">Connect to Beast Dash</Label>
        <Label fontSize={size.md} tint={color.muted}>
          {unpaired ? 'This phone is no longer paired. Get a new code from the dashboard.' : 'Enter the address of your dashboard and a pairing code.'}
        </Label>
        <TextInput
          placeholder="Address"
          defaultValue={known}
          onTextChanged={(change) => {
            address.current = change.text
          }}
          style={{ background: color.fill, cornerRadius: radius.md }}
          layout={{ height: TOUCH, paddingHorizontal: space.md }}
        />
        <TextInput
          placeholder="Pairing code"
          onTextChanged={(change) => {
            code.current = change.text
          }}
          style={{ background: color.fill, cornerRadius: radius.md }}
          layout={{ height: TOUCH, paddingHorizontal: space.md }}
        />
        {error !== null && <Label fontSize={size.md} tint={color.red}>{error}</Label>}
        <Press
          onTap={connect}
          style={{ background: color.accent, cornerRadius: radius.md, opacity: busy ? 0.4 : 1 }}
          layout={{ minHeight: TOUCH, justifyContent: 'center', alignItems: 'center' }}
        >
          <Label fontSize={size.md} tint={color.bg} weight="semibold">{busy ? 'Connecting…' : 'Connect'}</Label>
        </Press>
        {unpaired && <Button title="Try again" onTap={onRetry} />}
        {onDemo && !busy && <Button title="Try the demo" tint={color.dim} onTap={onDemo} />}
      </View>
    </KeyboardInset>
  )
}
