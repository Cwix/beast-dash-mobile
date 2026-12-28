import { useEffect, useMemo, useRef, useState } from 'react'
import { Accessible } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { Platform } from 'nitro-ui-core'
import { Keyboard, ScrollView, ScrollViewContent, TapGestureRecognizer, Text, useKeyboardInset, useSafeAreaInsets, View, type ViewDefinitionMap } from 'nitro-ui-renderer'
import { ASK_GAP_MS } from '../core/ask'
import { pair } from '../core/client'
import type { Ports, Server } from '../core/contract'
import { parsePairLink, type PairLink } from '../core/link'
import { Field, Logo, PillButton } from './kit'
import { color, space, type } from './theme'

type ViewRef = ViewDefinitionMap['View']['view']

function useFresh(guarded: boolean) {
  const [fresh, setFresh] = useState(guarded)
  useEffect(() => {
    const timer = setTimeout(() => setFresh(false), ASK_GAP_MS)
    return () => clearTimeout(timer)
  }, [])
  return fresh
}

function Address({ url }: { url: string }) {
  return <RichText runs={[{ text: url, code: true }]} size={type.mono.fontSize} lineHeight={type.mono.lineHeight} color={color.text} />
}

export function PairQuestion({ address, current, demo, onYes, onNo }: {
  address: string
  current: string
  demo: boolean
  onYes: () => void
  onNo: () => void
}) {
  const safe = useSafeAreaInsets()
  const fresh = useFresh(true)
  const again = address === current
  const title = demo ? 'Leave the demo?' : again ? 'Pair this phone again?' : 'Connect to another Beast Dash?'
  return (
    <View style={{ background: color.bg }} layout={{ flex: 1, paddingBottom: safe.bottom }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: space.xxl, paddingBottom: space.xl, paddingLeft: safe.left + space.xl, paddingRight: safe.right + space.xl, gap: space.md }}>
          <Accessible label={title} role="header">
            <Text {...type.headline} color={color.text}>{title}</Text>
          </Accessible>
          <Text {...type.body} color={color.muted}>A link wants to connect this phone to this address. Continue only if it is your dashboard.</Text>
          <Address url={address} />
          {demo ? (
            <Text {...type.body} color={color.muted}>The demo chats and what you wrote in them are deleted.</Text>
          ) : again ? (
            <Text {...type.body} color={color.muted}>This phone is already connected to it. Your chats and drafts stay.</Text>
          ) : (
            <>
              <Text {...type.body} color={color.muted}>Now connected to:</Text>
              <Address url={current} />
              <Text {...type.body} color={color.muted}>It stays connected until the new one is paired. Then its saved chats, drafts and unsent messages are deleted from this phone.</Text>
            </>
          )}
          <View layout={{ marginTop: space.sm, gap: 10 }}>
            <PillButton title="No" kind="secondary" onPress={onNo} />
            <PillButton title={demo ? 'Yes, leave the demo' : 'Yes, continue'} kind="primary" disabled={fresh} onPress={onYes} />
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}

export function PairingUnreadable({ onRetry, onPairAgain }: { onRetry: () => void; onPairAgain: () => void }) {
  const safe = useSafeAreaInsets()
  const title = 'The pairing of this phone could not be read'
  return (
    <View style={{ background: color.bg }} layout={{ flex: 1, paddingBottom: safe.bottom }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: safe.top + space.xxl, paddingBottom: space.xl, paddingLeft: safe.left + space.xl, paddingRight: safe.right + space.xl, gap: space.md }}>
          <Accessible label={title} role="header">
            <Text {...type.headline} color={color.text}>{title}</Text>
          </Accessible>
          <Text {...type.body} color={color.muted}>Try again first. If you pair this phone again, its saved chats, drafts and unsent messages are deleted.</Text>
          <View layout={{ marginTop: space.sm, gap: 10 }}>
            <PillButton title="Try again" kind="primary" onPress={onRetry} />
            <PillButton title="Pair again" kind="secondary" onPress={onPairAgain} />
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}

export function Connect({ ports, unpaired, known = '', link = null, scan, onScanned, onPaired, onRetry, onDemo, onCancel, onBusy, onEdit }: {
  ports: Ports
  unpaired: boolean
  known?: string
  link?: PairLink | null
  scan?: () => Promise<string | undefined>
  onScanned?: (url: string) => void
  onPaired: (server: Server) => void
  onRetry: () => void
  onDemo?: () => void
  onCancel?: () => void
  onBusy: (busy: boolean) => void
  onEdit: () => void
}) {
  const safe = useSafeAreaInsets()
  const inset = useKeyboardInset()
  const address = useRef(link?.address ?? known)
  const code = useRef(link?.code ?? '')
  const [filled, setFilled] = useState(link !== null)
  const [linked, setLinked] = useState(link !== null)
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fresh = useFresh(link !== null)
  const form = useRef<ViewRef>(null)
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      if (!form.current) return
      const { x, y } = recognizer.location(form.current)
      const { width, height } = form.current.getFrameInWindow()
      if (x < 0 || y < 0 || x > width || y > height) void Keyboard.dismiss()
    }
    return recognizer
  }, [])

  const check = () => {
    setFilled(address.current.trim() !== '' && code.current.trim() !== '')
    onEdit()
  }

  const connect = () => {
    if (busy) return
    Keyboard.dismiss()
    setBusy(true)
    onBusy(true)
    setError(null)
    pair(ports, address.current, code.current, Platform.OS === 'ios' ? 'iPhone' : 'Android').then((result) => {
      setBusy(false)
      onBusy(false)
      if ('error' in result) setError(result.message)
      else onPaired(result)
    })
  }

  const read = async () => {
    if (!scan || !onScanned) return
    void Keyboard.dismiss()
    setScanning(true)
    setError(null)
    try {
      const text = await scan()
      if (text === undefined) return
      if (parsePairLink(text)) onScanned(text)
      else setError('This is not the QR code for connecting a phone. Open Connect a phone on the dashboard and scan the code there.')
    } catch {
      setError('The camera could not be opened. Allow it for Beast Dash in the settings of the phone, or enter the address and the code.')
    } finally {
      setScanning(false)
    }
  }

  const intro = unpaired
    ? `This phone is no longer paired. ${link ? 'Tap Connect to pair it.' : 'Get a new code from the dashboard.'}`
    : link
      ? 'The address and the code are filled in. Tap Connect to pair.'
      : scan
        ? 'Scan the QR code from your dashboard, or enter its address and a pairing code.'
        : 'Enter the address of your dashboard and a pairing code.'

  return (
    <View gestureRecognizers={[tap]} style={{ background: color.bg }} layout={{ flex: 1, paddingBottom: safe.bottom + inset }}>
      <View isUserInteractionEnabled={false} style={{ background: { type: 'linear-gradient', colors: [color.glow, color.bg] } }} layout={{ position: 'absolute', top: 0, left: 0, right: 0, height: 300 }} />
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: inset > 0 ? safe.top + space.xl : 120, paddingBottom: space.xl, paddingLeft: safe.left + space.xl, paddingRight: safe.right + space.xl }}>
          {inset === 0 && <View layout={{ alignSelf: 'flex-start' }}>
            <Accessible label="Beast Dash" role="image">
              <Logo size={72} corner={18} />
            </Accessible>
          </View>}
          <Accessible label="Connect to Beast Dash" role="header">
            <Text {...type.display} color={color.text} layout={{ marginTop: 28, maxWidth: type.display.fontSize * 7 }}>Connect to Beast Dash</Text>
          </Accessible>
          <Text {...type.body} color={unpaired ? color.amber : color.muted} layout={{ marginTop: 10, marginBottom: 28 }}>
            {intro}
          </Text>
          {scan && (
            <View layout={{ marginBottom: 18 }}>
              <PillButton title="Scan QR code" kind="secondary" icon="camera" disabled={busy || scanning} onPress={read} />
            </View>
          )}
          <View ref={form} layout={{ gap: 10 }}>
            <Field
              variant="connect"
              icon="globe"
              placeholder="Address"
              defaultValue={link?.address ?? known}
              disabled={busy}
              onTextChanged={(text) => {
                address.current = text
                setLinked(false)
                check()
              }}
            />
            <Field
              variant="connect"
              icon="key"
              placeholder="Pairing code"
              defaultValue={link?.code ?? ''}
              disabled={busy}
              onTextChanged={(text) => {
                code.current = text
                check()
              }}
            />
            {linked && link && (
              <View layout={{ gap: space.xs, paddingHorizontal: space.xs }}>
                <Text {...type.callout} color={color.muted}>Connect only if this is your dashboard:</Text>
                <Address url={link.address} />
              </View>
            )}
            {error !== null && <Text {...type.callout} color={color.red} layout={{ paddingHorizontal: space.xs }}>{error}</Text>}
          </View>
          <View layout={{ marginTop: 18, gap: 10 }}>
            <PillButton title="Connect" kind="primary" size={56} busy={busy && 'Connecting…'} disabled={!filled || fresh} onPress={connect} />
            {unpaired && <PillButton title="Try again" kind="ghost" onPress={onRetry} />}
            {onDemo && !busy && <PillButton title="Try the demo" kind="ghost" onPress={onDemo} />}
            {onCancel && <PillButton title="Cancel" kind="ghost" onPress={onCancel} />}
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
