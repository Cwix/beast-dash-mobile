import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { Accessible, BDChrome, Spinner } from 'app-bdchrome'
import { Text, TextInput, useSafeAreaInsets, useViewSize, View, type TextInputRef } from 'nitro-ui-renderer'
import type { Attachments } from '../core/attachments'
import type { Chat, OutboxItem, SendMode } from '../core/contract'
import type { Dictation } from '../core/dictation'
import type { Outbox } from '../core/outbox'
import type { Plans } from '../core/plans'
import { AttachButton, AttachmentStrip, attachCopied, type Pickers } from './Attachments'
import { canSend, ComposerHeight } from './chatChrome'
import { DictationBar, MicButton, useListening, VoicePanel } from './Dictation'
import { Appear, Float, Icon, PillButton, RoundButton } from './kit'
import { Press } from './rows/parts'
import { weight } from './rows/tokens'
import { color, INPUT_MAX_HEIGHT, radius, space, TOUCH, type } from './theme'

const PILL_HEIGHT = 52
const FIELD_LINE = 22
const PILL_GAP = 6
const ASIDE = /^\s*\/(side|btw)(?=\s|$)/i
const SIDE_ONLY = /^\s*\/side(?=\s|$)/i

export function Measured({ children }: { children: ReactNode }) {
  const { ref, size } = useViewSize()
  const height = useContext(ComposerHeight)
  useLayoutEffect(() => {
    if (size) height.set(size.height)
  }, [height, size])
  return <View ref={ref}>{children}</View>
}

export function Chip({ words, tall, busy, alert, asks }: { words: string; tall?: boolean; busy?: boolean; alert?: boolean; asks?: boolean }) {
  return (
    <View
      style={{ background: color.surface2, borderColor: color.edge, cornerRadius: tall ? radius.bubble : radius.lg }}
      layout={{ minHeight: tall ? 36 : 28, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: tall ? space.sm : 6, paddingHorizontal: tall ? 14 : space.md, paddingVertical: space.xs }}
    >
      {busy && <Spinner color={color.cyan} size={14} lineWidth={2} animating />}
      {alert && <Icon name="alert" size={14} color={color.red} />}
      {asks && <Icon name="alert" size={14} color={color.amber} />}
      <Text {...(tall ? type.sub : type.caption)} fontWeight={weight('semibold')} color={alert ? color.red : asks ? color.text : color.muted} layout={{ flexShrink: 1 }}>{words}</Text>
    </View>
  )
}

export function Composer({ session, chat, outbox, attachments, dictation, media, working, demo, onSend, inputRef, problem = null, placeholder = 'Message', onAside, answers = null, above = null }: {
  session: string
  chat: Pick<Chat, 'send' | 'stop'>
  outbox: Pick<Outbox, 'draft' | 'setDraft' | 'subscribe'>
  attachments: Attachments
  dictation: Dictation
  media: Pickers
  working: boolean
  demo?: boolean
  onSend?: () => void
  inputRef?: RefObject<TextInputRef | null>
  problem?: string | null
  placeholder?: string
  onAside?: ((question: string) => void) | null
  answers?: { count: number; total: number; send: Plans['send']; onOpen: () => void; onDiscard: () => void } | null
  above?: ReactNode
}) {
  const safe = useSafeAreaInsets()
  const own = useRef<TextInputRef>(null)
  const input = inputRef ?? own
  const [initial] = useState(() => outbox.draft(session))
  const [notice, setNotice] = useState<string | null>(null)
  const waiting = useSyncExternalStore(attachments.subscribe, attachments.waiting)
  const attached = useSyncExternalStore(attachments.subscribe, attachments.list).length
  const hasText = useSyncExternalStore(outbox.subscribe, () => canSend(outbox.draft(session), 0))
  const staged = answers?.count ?? 0
  const [discarding, setDiscarding] = useState(false)
  const ready = hasText || attached > 0 || staged > 0
  const listening = useListening(dictation)
  const latest = useRef({ session, chat })
  latest.current = { session, chat }
  const spokenIn = useRef(session)

  useEffect(() => {
    const show = () => {
      const box = input.current
      const draft = outbox.draft(session)
      if (!box || box.text === draft) return
      BDChrome.finishComposing(box)
      box.setText(draft)
      if (box.isFocused) BDChrome.caretToEnd()
    }
    const unsubscribe = outbox.subscribe((changed) => {
      if (changed === session) show()
    })
    show()
    return unsubscribe
  }, [input, outbox, session])

  useEffect(() => {
    if (demo || !input.current) return
    BDChrome.acceptPaste(input.current, (copied) => {
      attachCopied(attachments, media, copied).catch((failure: Error) => setNotice(failure.message))
    })
  }, [attachments, demo, input, media])

  useLayoutEffect(() => {
    if (!listening) return
    spokenIn.current = latest.current.session
    input.current?.blur()
  }, [input, listening])

  const typedAfter = (said: string) => {
    const draft = outbox.draft(latest.current.session)
    const rest = draft.startsWith(said) ? draft.slice(said.length) : ''
    return /^\s/.test(rest) || !/\S$/.test(said) ? rest.trimStart() : ''
  }
  const wordsOf = (said: string) => (typedAfter(said) ? said : outbox.draft(latest.current.session))

  const deliver = (message: string, mode: SendMode, said: string) => (answers ? answers.send(session, message, (whole) => post(whole, mode, said)) : post(message, mode, said))

  const post = async (message: string, mode: SendMode, said: string) => {
    const from = latest.current
    const typed = wordsOf(said)
    const rest = typedAfter(said)
    const composed = message !== typed.trim()
    if (rest || composed) outbox.setDraft(from.session, rest || message)
    onSend?.()
    const item = await from.chat.send(message, mode)
    if (item.state === 'failed') {
      setNotice(item.error)
      if (composed) for (const box of [from.session, latest.current.session]) outbox.setDraft(box, outbox.draft(box).replace(message, () => typed))
    }
    return item
  }

  const handOver = async (message: string, mode: SendMode, said: string): Promise<OutboxItem> => {
    outbox.setDraft(session, typedAfter(said))
    onAside?.(message.replace(ASIDE, '').trim())
    return { id: '', session, text: message, mode, state: 'sent', at: 0, error: null }
  }

  const send = (mode: SendMode) => {
    const said = outbox.draft(session)
    if (!canSend(outbox.draft(session), attachments.list().length)) {
      if (staged === 0) return
      BDChrome.haptic(mode === 'now' ? 'light' : 'medium')
      setNotice(null)
      deliver('', mode, said).catch((failure: unknown) => setNotice(failure instanceof Error ? failure.message : 'Not sent'))
      return
    }
    if (onAside === null && SIDE_ONLY.test(outbox.draft(session))) return setNotice('Side chats are not available in this chat')
    BDChrome.haptic(mode === 'now' ? 'light' : 'medium')
    setNotice(null)
    const aside = !!onAside && ASIDE.test(outbox.draft(session))
    attachments.send(() => wordsOf(said), (message) => (aside ? handOver(message, mode, said) : deliver(message, mode, said))).then(
      (result) => {
        if (result.sent) return
        if (result.reason === 'busy') setNotice('Still sending the last message')
        if (result.reason === 'failed') setNotice('An upload failed')
      },
      (failure: unknown) => setNotice(failure instanceof Error ? failure.message : 'Not sent'),
    )
  }

  const submit = useRef(send)
  submit.current = send
  useEffect(() => dictation.onDelivered(() => {
    if (spokenIn.current === latest.current.session) submit.current('now')
  }), [dictation])

  const stop = () => {
    BDChrome.haptic('medium')
    setNotice(null)
    chat.stop().catch((failure: unknown) => setNotice(failure instanceof Error ? failure.message : 'Not stopped'))
  }

  return (
    <Measured>
      <View layout={{ paddingLeft: safe.left + space.md, paddingRight: safe.right + space.md, paddingBottom: PILL_GAP }}>
        {above}
        {[problem, notice].map((words, index) => words !== null && (
          <View key={index} layout={{ alignItems: 'flex-start', paddingLeft: 2, paddingBottom: space.sm }}>
            <Appear><Chip words={words} alert /></Appear>
          </View>
        ))}
        {working && (hasText || staged > 0) && (
          <View layout={{ alignItems: 'flex-start', paddingLeft: 2, paddingBottom: space.sm }}>
            <Appear><Chip words="Hold Send to queue" /></Appear>
          </View>
        )}
        <Float shape="composer" layout={{ padding: (PILL_HEIGHT - TOUCH) / 2 }}>
          <DictationBar dictation={dictation} />
          {answers && staged > 0 && discarding && (
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.md }}>
              <Text {...type.callout} color={color.text} layout={{ flex: 1 }}>{staged === 1 ? 'Delete the answer?' : `Delete ${staged} answers?`}</Text>
              <PillButton title="Keep" kind="ghost" size={44} onPress={() => setDiscarding(false)} />
              <PillButton
                title="Delete"
                kind="danger"
                size={44}
                onPress={() => {
                  setDiscarding(false)
                  answers.onDiscard()
                }}
              />
            </View>
          )}
          {answers && staged > 0 && !discarding && (
            <View layout={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.xs }}>
              <Accessible label={`${staged} of ${answers.total} questions answered, open`} role="button" ripple={color.ripple} style={{ cornerRadius: radius.lg }} layout={{ flex: 1 }}>
                <Press onTap={answers.onOpen} layout={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm }}>
                  <Icon name="check" size={18} color={color.green} />
                  <View layout={{ flex: 1 }}>
                    <Text {...type.callout} fontWeight={weight('semibold')} color={color.text} numberOfLines={1}>{staged === answers.total ? (staged === 1 ? '1 answer' : `${staged} answers`) : `${staged} of ${answers.total} answers`}</Text>
                    <Text {...type.sub} color={color.dim} numberOfLines={1}>Go with your next message</Text>
                  </View>
                </Press>
              </Accessible>
              <RoundButton icon="x" label="Remove the answers" tint={color.muted} fill="transparent" onPress={() => setDiscarding(true)} />
            </View>
          )}
          <AttachmentStrip attachments={attachments} />
          {listening && <VoicePanel dictation={dictation} />}
          <View style={{ opacity: listening ? 0 : 1 }} layout={{ flexDirection: 'row', alignItems: 'flex-end', height: listening ? 0 : undefined, overflow: listening ? 'hidden' : undefined }}>
            {!demo && <AttachButton attachments={attachments} media={media} />}
            <TextInput
              ref={input}
              multiline
              placeholder={staged > 0 ? 'Add something, or just send' : placeholder}
              defaultValue={initial}
              onTextChanged={(change) => {
                setNotice(null)
                outbox.setDraft(session, change.text)
              }}
              style={{ background: 'transparent' }}
              layout={{ flex: 1, height: undefined, minHeight: TOUCH, maxHeight: INPUT_MAX_HEIGHT, paddingHorizontal: demo ? space.md : 6, paddingVertical: (TOUCH - FIELD_LINE) / 2 }}
            />
            {!demo && <MicButton dictation={dictation} />}
            {working && (
              <Appear>
                <View>
                  <RoundButton icon="stop" label="Stop" tint={color.red} fill={color.panel} onPress={stop} />
                  <View isUserInteractionEnabled={false} layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }}>
                    <Spinner color={color.red} size={36} lineWidth={1.5} animating={!BDChrome.reduceMotion()} />
                  </View>
                </View>
              </Appear>
            )}
            {waiting ? (
              <Accessible label="Cancel" role="button" ripple={color.ripple} style={{ cornerRadius: TOUCH / 2 }}>
                <Press onTap={attachments.cancelSend} layout={{ height: TOUCH, paddingHorizontal: space.md, alignItems: 'center', justifyContent: 'center' }}>
                  <Text {...type.callout} fontWeight={weight('semibold')} color={color.text} numberOfLines={1} iosRenderer="core-text">Cancel</Text>
                </Press>
              </Accessible>
            ) : (
              <RoundButton
                icon="arrow-up"
                label="Send"
                tint={ready ? color.onPrimary : color.off}
                fill={ready ? color.primary : color.panel}
                disabled={!ready}
                onPress={() => send('now')}
                onHold={() => send('queue')}
              />
            )}
          </View>
        </Float>
      </View>
    </Measured>
  )
}
