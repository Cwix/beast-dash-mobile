import { useRef, useState } from 'react'
import { BDChrome } from 'app-bdchrome'
import { Text, View } from 'nitro-ui-renderer'
import { MAX_ANSWER, REPORT_REASONS, type Report } from '../core/report'
import { Field, Group, GroupRow, PillButton } from './kit'
import { color, radius, space, type } from './theme'

export function ReportAnswer({ answer, report, onCancel }: {
  answer: string
  report: (report: Report) => Promise<void>
  onCancel: () => void
}) {
  const note = useRef('')
  const [reported] = useState(() => answer.slice(0, MAX_ANSWER))
  const [reason, setReason] = useState<Report['reason'] | null>(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = () => {
    if (busy || reason === null) return
    setBusy(true)
    setError(null)
    report({ reason, note: note.current, answer: reported }).then(
      () => {
        BDChrome.haptic('success')
        setSent(true)
      },
      (failure: unknown) => {
        setBusy(false)
        setError(failure instanceof Error ? failure.message : 'That did not work')
      },
    )
  }

  if (sent) return <Text {...type.callout} color={color.text} layout={{ paddingHorizontal: space.sm }}>Thank you. The report was sent.</Text>

  return (
    <View layout={{ gap: space.md }}>
      <Text {...type.callout} color={color.text} layout={{ paddingHorizontal: space.sm }}>What is wrong with the last answer?</Text>
      <Group>
        {REPORT_REASONS.map((one) => <GroupRow key={one} label={one} selected={one === reason} disabled={busy} onPress={() => setReason(one)} />)}
      </Group>
      <Field
        placeholder="Add a note (optional)"
        multiline
        disabled={busy}
        onTextChanged={(text) => {
          note.current = text
        }}
      />
      <Text {...type.sub} color={color.muted} layout={{ paddingHorizontal: space.sm }}>
        The reason, your note and the answer below go to the developer of the app. Do not send it if it contains private data.
      </Text>
      {error !== null && <Text {...type.sub} color={color.red} layout={{ paddingHorizontal: space.sm }}>{error}</Text>}
      <View layout={{ flexDirection: 'row', gap: 10 }}>
        <View layout={{ flex: 1 }}>
          <PillButton title="Send report" kind="primary" disabled={reason === null} busy={busy && 'Sending…'} onPress={send} />
        </View>
        <View layout={{ flex: 1 }}>
          <PillButton title="Cancel" kind="secondary" disabled={busy} onPress={onCancel} />
        </View>
      </View>
      <View style={{ background: color.surface, borderColor: color.line, cornerRadius: radius.card }} layout={{ borderWidth: 1, padding: space.md }}>
        <Text {...type.sub} color={color.dim}>{reported}</Text>
      </View>
    </View>
  )
}
