import { useRef, useState, useSyncExternalStore } from 'react'
import { BDChrome } from 'app-bdchrome'
import { Keyboard, Text, View } from 'nitro-ui-renderer'
import type { Connection, PlanDetail } from '../core/contract'
import type { Outbox, Write } from '../core/outbox'
import { continuePlan, liveChatsOf, planRunOf, updatePlan, type Plans } from '../core/plans'
import { chatName } from './Chats'
import SHARED_CHAT from '../core/shared-chat.cjs'
import { Field, Float, Group, GroupRow, Icon, PillButton } from './kit'
import { color, space, type } from './theme'

type Run = ReturnType<typeof planRunOf>
const JOB_SHOWN_MS = 3000

type Done = { ok: true; note?: string | null } | { ok: false; error: string }

function useWork() {
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const [words, setWords] = useState<{ text: string; bad: boolean } | null>(null)
  const run = async (work: () => Promise<Done>) => {
    if (running.current) return false
    running.current = true
    BDChrome.haptic('light')
    setBusy(true)
    setWords(null)
    const result = await work()
    running.current = false
    setBusy(false)
    if (!result.ok) setWords({ text: result.error, bad: true })
    else if (result.note) setWords({ text: result.note, bad: false })
    return result.ok
  }
  return { busy, words, run }
}

const Said = ({ words }: { words: { text: string; bad: boolean } }) => <Text {...type.sub} color={words.bad ? color.red : color.amber}>{words.text}</Text>

const clearingShown = (connection: Connection, name: string) => {
  const isShown = () => SHARED_CHAT.planClearing(connection.state()?.claude?.schedule, name) !== null
  return isShown() ? undefined : new Promise<void>((resolve) => {
    const shown = () => {
      clearTimeout(late)
      stop()
      resolve()
    }
    const late = setTimeout(shown, JOB_SHOWN_MS)
    const stop = connection.subscribe(() => {
      if (isShown()) shown()
    })
  })
}

export function PlanRunLine({ plans, name, run, topic, live, again }: { plans: Plans; name: string; run: Run; topic: string; live: boolean; again: boolean }) {
  const work = useWork()
  const turn = (on: boolean) => void work.run(() => plans.auto(name, topic, on))
  return (
    <View layout={{ paddingBottom: space.sm }}>
      <Float shape="composer" layout={{ paddingLeft: space.lg, paddingRight: space.xs, paddingVertical: space.xs, justifyContent: 'center' }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Icon name="play" size={16} color={run.stuck ? color.amber : color.cyan} />
          <View layout={{ flex: 1 }}>
            <Text {...type.sub} color={color.text} numberOfLines={1}>{run.line}</Text>
            <Text {...type.caption} color={color.muted} numberOfLines={1}>{topic}</Text>
          </View>
          {run.stuck && again && <PillButton title="Try again" kind="secondary" size={44} disabled={work.busy || !live} onPress={() => turn(true)} />}
          {!run.stopping && <PillButton title="Turn off" kind="ghost" size={44} disabled={work.busy || !live} onPress={() => turn(false)} />}
        </View>
        {work.words && <Said words={work.words} />}
      </Float>
    </View>
  )
}

export function PlanRun({ plan, chat, connection, plans, write, outbox, newId }: { plan: PlanDetail; chat?: string; connection: Connection; plans: Plans; write: Write; outbox: Pick<Outbox, 'send' | 'draft' | 'setDraft'>; newId: () => string }) {
  const state = useSyncExternalStore(connection.subscribe, connection.state)
  const sessions = useSyncExternalStore(connection.subscribe, connection.sessions)
  const link = useSyncExternalStore(connection.subscribe, connection.link)
  const work = useWork()
  const [editing, setEditing] = useState(false)
  const [sent, setSent] = useState(false)
  const note = useRef('')
  const clearId = useRef<string | null>(null)
  const name = plans.chatOf(plan.id, chat)
  if (name === null || !plan.topic) return null
  const { topic } = plan
  const run = planRunOf(state, sessions, plan, name)
  const off = work.busy || link !== 'live'
  const turn = (on: boolean) => void work.run(() => plans.auto(name, topic, on))
  const update = async () => {
    void Keyboard.dismiss()
    const done = await work.run(async () => {
      const result = await updatePlan(outbox, name, topic, note.current, run.claude?.state === 'working' ? 'queue' : 'now')
      setSent(result.ok && result.note === null)
      return result
    })
    if (!done) return
    note.current = ''
    setEditing(false)
  }
  const clear = () => void work.run(async () => {
    clearId.current ??= newId()
    const result = await continuePlan(write, link, name, topic, clearId.current)
    if (result.ok || result.reason !== 'unconfirmed') clearId.current = null
    if (result.ok) await clearingShown(connection, name)
    return result
  })
  const several = liveChatsOf(plan, sessions).length > 1
  const target = several && run.claude ? chatName(sessions.find((session) => session.name === name)!, state?.projects ?? []).title : null

  if (editing) {
    return (
      <View layout={{ gap: space.md, paddingTop: space.sm }}>
        <Text {...type.callout} color={color.muted} layout={{ paddingHorizontal: space.xs }}>Claude updates the plan in its chat and says what changed. New steps wait for your go.</Text>
        <Field placeholder="What should change? (optional)" defaultValue={note.current} multiline disabled={work.busy} onTextChanged={(text) => { note.current = text }} />
        {work.words && <Said words={work.words} />}
        <PillButton title="Send to Claude" kind="primary" size={44} disabled={link !== 'live'} busy={work.busy && 'Sending…'} onPress={() => void update()} />
        <PillButton
          title="Cancel"
          kind="secondary"
          size={44}
          disabled={work.busy}
          onPress={() => {
            void Keyboard.dismiss()
            note.current = ''
            setEditing(false)
          }}
        />
      </View>
    )
  }

  const words = run.possible && (run.clearing && !run.auto ? 'Clears and continues when Claude is free' : run.text)
  return (
    <View layout={{ gap: space.sm, paddingTop: space.sm }}>
      <Group>
        {run.possible && <GroupRow label="Run to the end" icon="play" on={run.on} disabled={off} onPress={() => turn(!run.on)} />}
        {run.possible && !run.auto && !run.clearing && <GroupRow label="Clear and continue" icon="refresh" disabled={off} onPress={clear} />}
        <GroupRow
          label="Edit plan"
          icon="pencil"
          chevron
          disabled={off}
          onPress={() => {
            setSent(false)
            setEditing(true)
          }}
        />
      </Group>
      <View layout={{ paddingHorizontal: space.xs, gap: space.xs }}>
        {target && <Text {...type.sub} color={color.muted} numberOfLines={1}>{`In the chat “${target}”`}</Text>}
        {words ? <Text {...type.sub} color={run.stuck ? color.amber : color.muted}>{words}</Text> : null}
        {sent && <Text {...type.sub} color={color.muted}>Sent. Claude updates the plan in its chat.</Text>}
        {work.words && <Said words={work.words} />}
      </View>
      {run.stuck && <PillButton title="Try again" kind="secondary" size={44} disabled={off} onPress={() => turn(true)} />}
    </View>
  )
}
