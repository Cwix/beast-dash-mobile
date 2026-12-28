import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { Accessible, BDChrome, Spinner } from 'app-bdchrome'
import { Text, TextInput, useSafeAreaInsets, useViewSize, View, type TextInputRef } from 'nitro-ui-renderer'
import type { Attachments } from '../core/attachments'
import type { Chat, OutboxItem, SendMode } from '../core/contract'
import type { Dictation } from '../core/dictation'
import type { Outbox } from '../core/outbox'
import { AttachButton, AttachmentStrip, type Pickers } from './Attachments'
import { canSend, ComposerHeight } from './chatChrome'
import { DictationBar, MicButton, useListening, VoicePanel } from './Dictation'
import type { IconName } from './icons'
import { Appear, Float, Icon } from './kit'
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

function Round({ icon, label, tint, fill, ring, disabled, onTap, onHold }: { icon: IconName; label: string; tint: string; fill: string; ring?: string; disabled?: boolean; onTap: () => void; onHold?: () => void }) {
  return (
    <Accessible label={label} role="button" disabled={disabled} ripple={color.ripple} style={{ cornerRadius: TOUCH / 2 }}>
      <Press onTap={onTap} onHold={onHold} layout={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ background: fill, borderColor: ring, cornerRadius: radius.pill }} layout={{ width: 36, height: 36, borderWidth: ring ? 1 : 0, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={18} color={tint} />
        </View>
      </Press>
    </Accessible>
  )
}

export function Composer({ session, chat, outbox, attachments, dictation, media, working, demo, onSend, inputRef, problem = null, placeholder = 'Message', onAside }: {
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
}) {
  const safe = useSafeAreaInsets()
  const own = useRef<TextInputRef>(null)
  const input = inputRef ?? own
  const [initial] = useState(() => outbox.draft(session))
  const [notice, setNotice] = useState<string | null>(null)
  const waiting = useSyncExternalStore(attachments.subscribe, attachments.waiting)
  const attached = useSyncExternalStore(attachments.subscribe, attachments.list).length
  const hasText = useSyncExternalStore(outbox.subscribe, () => canSend(outbox.draft(session), 0))
  const ready = hasText || attached > 0
  const listening = useListening(dictation)
  const latest = useRef({ session, chat })
  latest.current = { session, chat }

  useEffect(() => {
    const show = () => {
      const box = input.current
      const draft = outbox.draft(session)
      if (!box || box.text === draft) return
      box.setText(draft)
      if (box.isFocused) BDChrome.caretToEnd()
    }
    const unsubscribe = outbox.subscribe((changed) => {
      if (changed === session) show()
    })
    show()
    return unsubscribe
  }, [input, outbox, session])

  useLayoutEffect(() => {
    if (listening) input.current?.blur()
  }, [input, listening])

  const deliver = async (message: string, mode: SendMode) => {
    const from = latest.current
    const typed = outbox.draft(from.session)
    const composed = message !== typed.trim()
    if (composed) outbox.setDraft(from.session, message)
    onSend?.()
    const item = await from.chat.send(message, mode)
    if (item.state === 'failed') {
      setNotice(item.error)
      if (composed) for (const box of [from.session, latest.current.session]) outbox.setDraft(box, outbox.draft(box).replace(message, () => typed))
    }
    return item
  }

  const handOver = async (message: string, mode: SendMode): Promise<OutboxItem> => {
    outbox.setDraft(session, '')
    onAside?.(message.replace(ASIDE, '').trim())
    return { id: '', session, text: message, mode, state: 'sent', at: 0, error: null }
  }

  const send = (mode: SendMode) => {
    if (!canSend(outbox.draft(session), attachments.list().length)) return
    if (onAside === null && SIDE_ONLY.test(outbox.draft(session))) return setNotice('Side chats are not available in this chat')
    BDChrome.haptic(mode === 'now' ? 'light' : 'medium')
    setNotice(null)
    const aside = !!onAside && ASIDE.test(outbox.draft(session))
    attachments.send(() => outbox.draft(latest.current.session), (message) => (aside ? handOver(message, mode) : deliver(message, mode))).then(
      (result) => {
        if (result.sent) return
        if (result.reason === 'busy') setNotice('Still sending the last message')
        if (result.reason === 'failed') setNotice('An upload failed')
      },
      (failure: unknown) => setNotice(failure instanceof Error ? failure.message : 'Not sent'),
    )
  }

  const stop = () => {
    BDChrome.haptic('medium')
    setNotice(null)
    chat.stop().catch((failure: unknown) => setNotice(failure instanceof Error ? failure.message : 'Not stopped'))
  }

  return (
    <Measured>
      <View layout={{ paddingLeft: safe.left + space.md, paddingRight: safe.right + space.md, paddingBottom: PILL_GAP }}>
        {[problem, notice].map((words, index) => words !== null && (
          <View key={index} layout={{ alignItems: 'flex-start', paddingLeft: 2, paddingBottom: space.sm }}>
            <Appear><Chip words={words} alert /></Appear>
          </View>
        ))}
        {working && hasText && (
          <View layout={{ alignItems: 'flex-start', paddingLeft: 2, paddingBottom: space.sm }}>
            <Appear><Chip words="Hold Send to queue" /></Appear>
          </View>
        )}
        <Float shape="composer" layout={{ padding: (PILL_HEIGHT - TOUCH) / 2 }}>
          <DictationBar dictation={dictation} />
          <AttachmentStrip attachments={attachments} />
          {listening && <VoicePanel dictation={dictation} />}
          <View style={{ opacity: listening ? 0 : 1 }} layout={{ flexDirection: 'row', alignItems: 'flex-end', height: listening ? 0 : undefined, overflow: listening ? 'hidden' : undefined }}>
            {!demo && <AttachButton attachments={attachments} media={media} />}
            <TextInput
              ref={input}
              multiline
              placeholder={placeholder}
              defaultValue={initial}
              onTextChanged={(change) => {
                setNotice(null)
                outbox.setDraft(session, change.text)
              }}
              style={{ background: 'transparent' }}
              layout={{ flex: 1, height: undefined, minHeight: TOUCH, maxHeight: INPUT_MAX_HEIGHT, paddingHorizontal: demo ? space.md : 6, paddingVertical: (TOUCH - FIELD_LINE) / 2 }}
            />
            {!demo && <MicButton dictation={dictation} />}
            {working && <Appear><Round icon="stop" label="Stop" tint={color.red} fill={color.redSoft} ring={color.redRing} onTap={stop} /></Appear>}
            {waiting ? (
              <Accessible label="Cancel" role="button" ripple={color.ripple} style={{ cornerRadius: TOUCH / 2 }}>
                <Press onTap={attachments.cancelSend} layout={{ height: TOUCH, paddingHorizontal: space.md, alignItems: 'center', justifyContent: 'center' }}>
                  <Text {...type.callout} fontWeight={weight('semibold')} color={color.text} numberOfLines={1} iosRenderer="core-text">Cancel</Text>
                </Press>
              </Accessible>
            ) : (
              <Round
                icon="arrow-up"
                label="Send"
                tint={ready ? color.onPrimary : color.off}
                fill={ready ? color.primary : color.panel}
                disabled={!ready}
                onTap={() => send('now')}
                onHold={() => send('queue')}
              />
            )}
          </View>
        </Float>
      </View>
    </Measured>
  )
}
