import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Accessible, BDChrome, PasteButton, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { ScrollView, ScrollViewContent, Text, useKeyboardInset, useSafeAreaInsets, View, type TextInputRef } from 'nitro-ui-renderer'
import type { Connection } from '../core/contract'
import { loginName } from '../core/newchat'
import { timeLeft, type AccountCard, type SignIns } from '../core/signin'
import { Field, Float, PillButton, useCopied, useNow } from './kit'
import { openLink } from './rows/actions'
import { color, space, type } from './theme'

export function SignInNotice({ signIns, session, card, name, codex, onOpen }: {
  signIns: SignIns
  session: string
  card: AccountCard
  name: string
  codex: boolean
  onOpen: (account: string) => void
}) {
  const busy = useSyncExternalStore(signIns.subscribe, () => signIns.of(card.account).sending.includes(session))
  const [dismissing, setDismissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const title = card.kind === 'expired' ? `${name} login expired` : card.kind === 'open' ? 'Sign-in is open' : 'Signed in again'
  const words =
    card.kind === 'expired' ? `${codex ? 'Codex' : 'Claude'} can't answer until you sign in again.` : card.kind === 'open' ? 'Finish it to go on with this chat.' : 'Your last message was not answered.'

  const run = (dismiss: boolean) => {
    BDChrome.haptic('light')
    setDismissing(dismiss)
    setError(null)
    void (dismiss ? signIns.dismiss(session) : signIns.sendAgain([session])).then((result) => {
      if (!result.ok) setError(result.error)
    })
  }

  return (
    <View layout={{ paddingBottom: space.sm }}>
      <Float shape="composer" layout={{ padding: space.lg, gap: space.md }}>
        <View layout={{ gap: space.xs }}>
          <Text {...type.rowTitle} color={color.text}>{title}</Text>
          <Text {...type.sub} color={color.muted}>{words}</Text>
          {error !== null && <Text {...type.sub} color={color.red}>{error}</Text>}
        </View>
        {card.kind === 'retry' ? (
          <View layout={{ flexDirection: 'row', gap: 10 }}>
            <View layout={{ flex: 1 }}>
              <PillButton title="Send again" kind="primary" size={44} busy={busy && !dismissing && 'Sending…'} disabled={busy} onPress={() => run(false)} />
            </View>
            <View layout={{ flex: 1 }}>
              <PillButton title="Dismiss" kind="ghost" size={44} disabled={busy} onPress={() => run(true)} />
            </View>
          </View>
        ) : (
          <PillButton title={card.kind === 'expired' ? 'Sign in' : 'Continue'} kind="primary" size={44} onPress={() => onOpen(card.account)} />
        )}
      </Float>
    </View>
  )
}

export function SignIn({ account, chat, connection, signIns, copy, onClose }: {
  account: string
  chat?: string
  connection: Connection
  signIns: SignIns
  copy: (text: string) => void
  onClose: () => void
}) {
  const safe = useSafeAreaInsets()
  const inset = useKeyboardInset()
  const state = useSyncExternalStore(connection.subscribe, connection.state)
  const view = useSyncExternalStore(signIns.subscribe, () => signIns.of(account))
  const now = useNow(1000, view.endsAt !== null)
  const [copied, setCopied] = useCopied()
  const [reached, setReached] = useState(view.url)
  const [typed, setTyped] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const code = useRef('')
  const input = useRef<TextInputRef>(null)

  useEffect(() => {
    void signIns.open(account)
    return () => {
      code.current = ''
    }
  }, [signIns, account])

  const done = view.phase === 'ok' && view.waiting.length === 0
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(onClose, 2000)
    return () => clearTimeout(timer)
  }, [done])

  const agent = view.codex ? 'Codex' : 'Claude'
  const title = `Sign in to ${agent}`
  const checking = view.phase === 'checking'
  const asking = view.phase === 'waiting' || checking

  useEffect(() => {
    if (asking) return
    code.current = ''
    setTyped(false)
  }, [asking])

  const pasting = view.problem !== null || (view.url !== '' && reached === view.url)
  const left = timeLeft(view.endsAt, now)
  const sending = view.sending.length > 0
  const here = chat !== undefined && view.waiting.includes(chat)
  const one = here ? chat : chat === undefined && view.waiting.length === 1 ? view.waiting[0] : undefined

  const openPage = () => {
    BDChrome.haptic('light')
    setReached(view.url)
    openLink(view.url)
  }

  const send = (text: string) => {
    BDChrome.haptic('light')
    code.current = ''
    setTyped(false)
    if (input.current) {
      BDChrome.finishComposing(input.current)
      input.current.setText('')
    }
    void signIns.code(account, text)
  }

  const sendAgain = (sessions: string[]) => {
    BDChrome.haptic('light')
    setError(null)
    void signIns.sendAgain(sessions).then((result) => {
      if (!result.ok) setError(result.error)
    })
  }

  const cancel = () => {
    void signIns.cancel(account).then((ended) => {
      if (ended) onClose()
    })
  }

  return (
    <View style={{ background: color.bg2 }} layout={{ flex: 1, paddingBottom: safe.bottom + inset }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: space.xl, paddingBottom: space.xl, paddingLeft: safe.left + space.xl, paddingRight: safe.right + space.xl, gap: space.md }}>
          <Accessible label={title} role="header">
            <Text {...type.headline} color={color.text}>{title}</Text>
          </Accessible>
          {state && <Text {...type.sub} color={color.dim}>{loginName(state, account)}</Text>}

          {view.phase === 'idle' && <PillButton title="Sign in" kind="primary" onPress={() => void signIns.open(account)} />}
          {view.phase === 'starting' && <PillButton title="Open sign-in page" kind="primary" busy="Opening…" onPress={openPage} />}

          {asking && !view.codex && (
            <>
              <Text {...type.body} color={color.muted}>1. Open the page and approve the sign-in.</Text>
              <Text {...type.body} color={color.muted}>2. Copy the code it shows and come back here.</Text>
              {pasting ? (
                <>
                  <PasteButton title="Paste" fill={color.primary} ink={color.onPrimary} disabled={checking} onPaste={send} layout={{ height: 52 }} />
                  <Field
                    ref={input}
                    masked
                    placeholder="Code from the page"
                    disabled={checking}
                    error={view.problem}
                    onTextChanged={(text) => {
                      code.current = text
                      setTyped(text.trim() !== '')
                    }}
                  />
                  {typed && <PillButton title="Continue" kind="secondary" size={44} disabled={checking} onPress={() => send(code.current)} />}
                </>
              ) : (
                <PillButton title="Open sign-in page" kind="primary" disabled={checking || !view.url} onPress={openPage} />
              )}
              <View layout={{ flexDirection: 'row', gap: 10 }}>
                {pasting && (
                  <View layout={{ flex: 1 }}>
                    <PillButton title="Open page again" kind="ghost" size={44} disabled={checking || !view.url} onPress={openPage} />
                  </View>
                )}
                <View layout={{ flex: 1 }}>
                  <PillButton
                    title={copied ? 'Copied' : 'Copy link'}
                    kind="ghost"
                    size={44}
                    disabled={checking || !view.url}
                    onPress={() => {
                      BDChrome.haptic('light')
                      copy(view.url)
                      setCopied(true)
                      setReached(view.url)
                    }}
                  />
                </View>
              </View>
              {left !== '' && <Text {...type.sub} color={color.dim} textAlign="center">{`Expires in ${left}`}</Text>}
            </>
          )}

          {asking && view.codex && (
            <>
              {view.deviceCode !== null && (
                <View layout={{ alignItems: 'center', paddingVertical: space.md }}>
                  <RichText runs={[{ text: view.deviceCode, code: true, bold: true }]} size={type.display.fontSize} lineHeight={type.display.lineHeight} color={color.text} />
                </View>
              )}
              <PillButton
                title="Copy code and open page"
                kind="primary"
                disabled={checking || !view.url || view.deviceCode === null}
                onPress={() => {
                  copy(view.deviceCode!)
                  openPage()
                }}
              />
              {view.problem !== null && <Text {...type.sub} color={color.red}>{view.problem}</Text>}
              {!checking && <Text {...type.sub} color={color.dim} textAlign="center">Waiting for you to sign in</Text>}
            </>
          )}

          {checking && (
            <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm }}>
              <Spinner color={color.cyan} size={20} lineWidth={2} animating />
              <Text {...type.callout} color={color.muted}>{view.codex ? 'Checking the login…' : 'Checking the code…'}</Text>
            </View>
          )}

          {view.phase === 'ok' && (
            <>
              <Text {...type.body} color={color.green}>Signed in</Text>
              {one !== undefined && <PillButton title="Send again" kind="primary" busy={sending && 'Sending…'} onPress={() => sendAgain([one])} />}
              {view.waiting.length > 1 && (
                <PillButton title={`Send again in all ${view.waiting.length} chats`} kind="secondary" disabled={sending} onPress={() => sendAgain(view.waiting)} />
              )}
              {error !== null && <Text {...type.sub} color={color.red}>{error}</Text>}
            </>
          )}

          {view.phase === 'failed' && (
            <>
              <Text {...type.body} color={color.red}>{view.problem ?? ''}</Text>
              <PillButton title="Start again" kind="primary" onPress={() => void signIns.open(account)} />
            </>
          )}

          {(asking || (view.phase === 'starting' && view.endsAt !== null)) && (
            <PillButton title="Cancel sign-in" kind="danger" size={44} onPress={cancel} />
          )}
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
