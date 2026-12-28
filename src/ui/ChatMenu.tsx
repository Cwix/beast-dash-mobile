import { useEffect, useRef, useState } from 'react'
import { BDChrome } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { ScrollView, ScrollViewContent, Text, View } from 'nitro-ui-renderer'
import type { Link, Project, Server, Session, Turn } from '../core/contract'
import { dashboardUrl, lastAnswer, renameChat } from '../core/newchat'
import type { Write } from '../core/outbox'
import type { Report } from '../core/report'
import { chatName } from './Chats'
import { Avatar, Field, Group, GroupRow, LinkState, PillButton } from './kit'
import { ReportAnswer } from './ReportAnswer'
import { openLink } from './rows/actions'
import { color, space, type } from './theme'

export function ChatMenu({ server, session, projects = [], turns, link, savedAt = null, write, copy, report, demo, onClose, onSide }: {
  server: Server
  session: Session
  projects?: Project[]
  turns: Turn[]
  link: Link
  savedAt?: number | null
  write: Write
  copy: (text: string) => void
  report: (report: Report) => Promise<void>
  demo: boolean
  onClose: () => void
  onSide?: () => void
}) {
  const current = session.claude?.label ?? ''
  const label = useRef(current)
  const [renaming, setRenaming] = useState(false)
  const [reporting, setReporting] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const answer = lastAnswer(turns)
  const project = projects.find((p) => p.id === session.project)
  const { title } = chatName(session, projects)
  const dot = <Text {...type.caption} color={color.muted} numberOfLines={1} iosRenderer="core-text">·</Text>

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])

  const save = () => {
    if (busy) return
    setBusy(true)
    setError(null)
    renameChat(write, link, session.name, label.current).then((result) => {
      setBusy(false)
      if (result.ok) {
        BDChrome.haptic('success')
        onClose()
      } else setError(result.error)
    })
  }

  const cancel = () => {
    label.current = current
    setError(null)
    setRenaming(false)
  }

  return (
    <View style={{ background: color.bg2 }} layout={{ flex: 1 }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ padding: space.md }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, marginBottom: space.lg }}>
            <Avatar project={project} size={36} live={link === 'live'} />
            <View layout={{ flex: 1, gap: 2 }}>
              <Text {...type.headline} color={color.text} numberOfLines={2}>{title}</Text>
              <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 }}>
                {project && (
                  <>
                    <RichText runs={[{ text: project.name, code: true }]} size={type.caption.fontSize} lineHeight={type.caption.lineHeight} color={color.muted} isUserInteractionEnabled={false} />
                    {dot}
                  </>
                )}
                {project?.org ? (
                  <>
                    <Text {...type.caption} color={color.muted} numberOfLines={1} iosRenderer="core-text">{project.org}</Text>
                    {dot}
                  </>
                ) : null}
                <LinkState link={link} savedAt={savedAt} />
              </View>
            </View>
          </View>
          {reporting !== null ? (
            <ReportAnswer answer={reporting} report={report} onCancel={() => setReporting(null)} />
          ) : renaming ? (
            <View layout={{ gap: space.md }}>
              <Field
                placeholder="Name of the chat (empty resets it)"
                defaultValue={current}
                disabled={busy}
                error={error}
                onTextChanged={(text) => {
                  label.current = text
                }}
              />
              <View layout={{ flexDirection: 'row', gap: 10 }}>
                <View layout={{ flex: 1 }}>
                  <PillButton title="Save name" kind="primary" busy={busy && 'Saving…'} onPress={save} />
                </View>
                <View layout={{ flex: 1 }}>
                  <PillButton title="Cancel" kind="secondary" disabled={busy} onPress={cancel} />
                </View>
              </View>
            </View>
          ) : (
            <Group>
              {onSide && <GroupRow label="Side chat" icon="side-chat" chevron onPress={onSide} />}
              <GroupRow label="Rename" icon="pencil" chevron onPress={() => setRenaming(true)} />
              <GroupRow
                label="Copy last answer"
                icon="copy"
                value={copied ? 'Copied' : undefined}
                disabled={answer === null}
                onPress={() => {
                  if (answer === null) return
                  copy(answer)
                  BDChrome.haptic('light')
                  setCopied(true)
                }}
              />
              <GroupRow label="Report last answer" icon="alert" chevron disabled={answer === null} onPress={() => setReporting(answer)} />
              {!demo && <GroupRow label="Open in browser" icon="ext" onPress={() => openLink(dashboardUrl(server, session.name))} />}
            </Group>
          )}
          <View layout={{ marginTop: space.md }}>
            <PillButton title="Close" kind="secondary" onPress={onClose} />
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
