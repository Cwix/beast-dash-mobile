import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { TextInput, View, type TextInputRef } from 'nitro-ui-renderer'
import type { Attachments } from '../core/attachments'
import type { Chat, SendMode } from '../core/contract'
import type { Dictation } from '../core/dictation'
import type { Outbox } from '../core/outbox'
import { AttachButton, AttachmentStrip, type Pickers } from './Attachments'
import { DictationBar, MicButton } from './Dictation'
import { Button, Label, Press } from './rows/parts'
import { color, INPUT_MAX_HEIGHT, radius, space, TOUCH } from './theme'

export function Composer({ session, chat, outbox, attachments, dictation, media, working, demo, onSend, inputRef }: {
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
}) {
  const own = useRef<TextInputRef>(null)
  const input = inputRef ?? own
  const [initial] = useState(() => outbox.draft(session))
  const [notice, setNotice] = useState<string | null>(null)
  const waiting = useSyncExternalStore(attachments.subscribe, attachments.waiting)

  useEffect(() => {
    const show = () => {
      const box = input.current
      const draft = outbox.draft(session)
      if (box && box.text !== draft) box.setText(draft)
    }
    const unsubscribe = outbox.subscribe((changed) => {
      if (changed === session) show()
    })
    show()
    return unsubscribe
  }, [input, outbox, session])

  const deliver = async (message: string, mode: SendMode) => {
    const typed = outbox.draft(session)
    const composed = message !== typed.trim()
    if (composed) outbox.setDraft(session, message)
    onSend?.()
    const item = await chat.send(message, mode)
    if (item.state === 'failed') {
      setNotice(item.error)
      if (composed) outbox.setDraft(session, outbox.draft(session).replace(message, () => typed))
    }
    return item
  }

  const send = (mode: SendMode) => {
    if (!outbox.draft(session).trim() && !attachments.list().length) return
    setNotice(null)
    attachments.send(() => outbox.draft(session), (message) => deliver(message, mode)).then(
      (result) => {
        if (result.sent) return
        if (result.reason === 'busy') setNotice('Still sending the last message')
        if (result.reason === 'failed') setNotice('An upload failed')
      },
      (failure: unknown) => setNotice(failure instanceof Error ? failure.message : 'Not sent'),
    )
  }

  const stop = () => {
    setNotice(null)
    chat.stop().catch((failure: unknown) => setNotice(failure instanceof Error ? failure.message : 'Not stopped'))
  }

  return (
    <View style={{ background: color.bg }} layout={{ gap: space.xs, paddingVertical: space.sm }}>
      <DictationBar dictation={dictation} />
      <AttachmentStrip attachments={attachments} />
      {notice !== null && (
        <View layout={{ paddingHorizontal: space.md }}>
          <Label tint={color.red}>{notice}</Label>
        </View>
      )}
      <View layout={{ paddingHorizontal: space.md }}>
        <TextInput
          ref={input}
          multiline
          placeholder="Message"
          defaultValue={initial}
          onTextChanged={(change) => {
            setNotice(null)
            outbox.setDraft(session, change.text)
          }}
          style={{ background: color.fill, cornerRadius: radius.lg }}
          layout={{ height: undefined, minHeight: TOUCH, maxHeight: INPUT_MAX_HEIGHT, paddingHorizontal: space.md, paddingVertical: 11 }}
        />
      </View>
      <View layout={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingHorizontal: space.md }}>
        <View layout={{ flex: 1 }}>
          {!demo && <AttachButton attachments={attachments} media={media} />}
        </View>
        {!demo && <MicButton dictation={dictation} />}
        {working && <Button title="Stop" tint={color.red} onTap={stop} />}
        {waiting ? (
          <Button title="Cancel" tint={color.dim} onTap={attachments.cancelSend} />
        ) : (
          <Press
            onTap={() => send('now')}
            onHold={() => send('queue')}
            style={{ background: color.accent, cornerRadius: radius.md }}
            layout={{ minWidth: 64, minHeight: TOUCH, paddingHorizontal: space.md, justifyContent: 'center', alignItems: 'center' }}
          >
            <Label tint={color.bg} weight="semibold">Send</Label>
          </Press>
        )}
      </View>
    </View>
  )
}
