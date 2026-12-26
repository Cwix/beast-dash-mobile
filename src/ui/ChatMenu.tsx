import { useRef, useState } from 'react'
import { Text, TextInput, View } from 'nitro-ui-renderer'
import type { Link, Server, Session, Turn } from '../core/contract'
import { dashboardUrl, lastAnswer, renameChat } from '../core/newchat'
import type { Write } from '../core/outbox'
import { Tap } from './Attachments'
import { openLink } from './rows/actions'
import { color } from './theme'

export function ChatMenu({ server, session, turns, link, write, copy, onClose }: {
  server: Server
  session: Session
  turns: Turn[]
  link: Link
  write: Write
  copy: (text: string) => void
  onClose: () => void
}) {
  const current = session.claude?.label ?? ''
  const label = useRef(current)
  const [renaming, setRenaming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const answer = lastAnswer(turns)

  const save = () => {
    if (busy) return
    setBusy(true)
    setError(null)
    renameChat(write, link, session.name, label.current).then((result) => {
      setBusy(false)
      if (result.ok) onClose()
      else setError(result.error)
    })
  }

  return (
    <View style={{ background: color.bg }} layout={{ padding: 12, gap: 8 }}>
      {renaming ? (
        <View layout={{ gap: 8 }}>
          <TextInput
            placeholder="Name of the chat (empty resets it)"
            defaultValue={current}
            onTextChanged={(change) => {
              label.current = change.text
            }}
            style={{ background: color.fill, cornerRadius: 10 }}
            layout={{ height: 44 }}
          />
          <Tap label={busy ? 'Saving…' : 'Save name'} color={color.accent} onPress={save} />
        </View>
      ) : (
        <Tap label="Rename" onPress={() => setRenaming(true)} />
      )}
      {answer !== null && (
        <Tap
          label="Copy last answer"
          onPress={() => {
            copy(answer)
            onClose()
          }}
        />
      )}
      <Tap label="Open in browser" onPress={() => openLink(dashboardUrl(server, session.name))} />
      {error !== null && <Text color={color.red} fontSize={13}>{error}</Text>}
      <Tap label="Close" color={color.dim} onPress={onClose} />
    </View>
  )
}
