import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react'
import { Accessible, BDChrome, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { Keyboard, ScrollView, ScrollViewContent, Text, useKeyboardInset, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import type { Connection, PlanDetail, PlanPhase, PlanQuestion, PlanTask, PlanTaskStatus } from '../core/contract'
import { blocksOf } from '../core/markdown'
import type { Plans } from '../core/plans'
import { Field, Icon, IconButton, PillButton, SectionLabel, TITLE_INSET, TopItems } from './kit'
import { Bar } from './Meter'
import { isFinished, Notice, planData, planTitle } from './Plans'
import { BlockView } from './rows/Blocks'
import { Press } from './rows/parts'
import { color, radius, space, type } from './theme'

const MARK = 18

const panel = { background: color.surface, borderColor: color.line, cornerRadius: radius.card }

type Actions = ComponentProps<typeof BlockView>['actions']

const mono = (text: string, tint: string) => (
  <RichText runs={[{ text, code: true }]} size={type.monoSm.fontSize} lineHeight={type.monoSm.lineHeight} color={tint} isUserInteractionEnabled={false} />
)

const toggled = <T,>(set: ReadonlySet<T>, value: T) => {
  const next = new Set(set)
  if (!next.delete(value)) next.add(value)
  return next
}

function Mark({ status }: { status: PlanTaskStatus }) {
  return (
    <View layout={{ width: MARK, height: MARK, alignItems: 'center', justifyContent: 'center' }}>
      {status === 'done' && <Icon name="check" size={MARK} color={color.green} />}
      {status === 'failed' && <Icon name="x" size={MARK} color={color.red} />}
      {status === 'blocked' && <Icon name="alert" size={MARK} color={color.amber} />}
      {status === 'doing' && <Spinner color={color.cyan} size={14} lineWidth={2} animating />}
      {status === 'todo' && <View style={{ borderColor: color.dim, cornerRadius: radius.pill }} layout={{ width: 12, height: 12, borderWidth: 1.5 }} />}
      {status === 'skipped' && <View style={{ background: color.off }} layout={{ width: 12, height: 2 }} />}
    </View>
  )
}

function Task({ task, open, actions, onToggle }: { task: PlanTask; open: boolean; actions: Actions; onToggle: () => void }) {
  return (
    <View>
      <View style={{ background: color.line }} layout={{ height: 1 }} />
      <Accessible label={[task.id, task.title, task.status, task.model, open ? 'shown' : 'hidden'].filter(Boolean).join(', ')} role="button" ripple={color.ripple}>
        <Press onTap={onToggle} layout={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
          <Mark status={task.status} />
          {mono(task.id, color.muted)}
          <Text {...type.callout} color={task.status === 'done' || task.status === 'skipped' ? color.dim : color.text} layout={{ flex: 1 }}>{task.title}</Text>
          {task.model ? <Text {...type.caption} fontWeight="regular" color={color.dim}>{task.model}</Text> : null}
        </Press>
      </Accessible>
      {open && (
        <View layout={{ paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm }}>
          {task.body.trim() ? (
            blocksOf(task.body).map((block, i) => <BlockView key={i} id={`plan:${task.id}:${i}`} block={block} actions={actions} tint={color.muted} />)
          ) : (
            <Text {...type.sub} color={color.dim}>This task has no card text.</Text>
          )}
        </View>
      )}
    </View>
  )
}

function Phase({ phase, open, tasks, actions, onToggle, onTask }: {
  phase: PlanPhase
  open: boolean
  tasks: ReadonlySet<string>
  actions: Actions
  onToggle: () => void
  onTask: (id: string) => void
}) {
  const title = [`Phase ${phase.n}`, phase.name].filter(Boolean).join(' · ')
  return (
    <View style={panel} layout={{ borderWidth: 1, overflow: 'hidden' }}>
      <Accessible label={`${title}, ${phase.done} of ${phase.total} done, ${open ? 'shown' : 'hidden'}`} role="button" ripple={color.ripple}>
        <Press onTap={onToggle} layout={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
          <Text {...type.rowTitle} color={color.text} layout={{ flex: 1 }}>{title}</Text>
          {mono(`${phase.done}/${phase.total}`, color.dim)}
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={16} color={color.dim} />
        </Press>
      </Accessible>
      {open && phase.tasks.map((task) => <Task key={task.id} task={task} open={tasks.has(task.id)} actions={actions} onToggle={() => onTask(task.id)} />)}
    </View>
  )
}

function Question({ question, actions, draft, error, live, onText, onFocusChange, onSend }: {
  question: PlanQuestion
  actions: Actions
  draft: string
  error: string | null
  live: boolean
  onText: (text: string) => void
  onFocusChange: (focused: boolean) => void
  onSend: () => void
}) {
  const about = [question.id, question.blocks.length > 0 ? `blocks ${question.blocks.join(', ')}` : ''].filter(Boolean).join(' · ')
  return (
    <View style={{ ...panel, borderColor: color.amber }} layout={{ borderWidth: 1, padding: space.lg, gap: space.sm }}>
      {blocksOf(question.q).map((block, i) => <BlockView key={i} id={`question:${question.id}:${i}`} block={block} actions={actions} />)}
      {blocksOf(question.detail ?? '').map((block, i) => <BlockView key={i} id={`detail:${question.id}:${i}`} block={block} actions={actions} tint={color.muted} fontSize={type.sub.fontSize} />)}
      {mono(about, color.dim)}
      <Field placeholder="Your answer" multiline defaultValue={draft} error={error} onTextChanged={onText} onFocusChange={onFocusChange} />
      <PillButton title="Send" kind="primary" size={44} disabled={!live} onPress={onSend} />
      {!live && <Text {...type.sub} color={color.dim}>No connection. Your text stays here.</Text>}
    </View>
  )
}

function Head({ plan }: { plan: PlanDetail }) {
  const { line, pct, count, tint } = planData(plan, { open: () => {}, first: true, last: true })
  const phase = !isFinished(plan) && plan.phase?.name ? plan.phase.name : ''
  return (
    <Accessible label={[planTitle(plan), line, phase, `${count} tasks done`].filter(Boolean).join(', ')} role="header">
      <View layout={{ paddingHorizontal: space.xs, gap: space.sm }}>
        <Text {...type.title} color={color.text}>{planTitle(plan)}</Text>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View layout={{ flex: 1 }}>
            <Bar pct={pct} tint={tint} />
          </View>
          {mono(count, color.dim)}
        </View>
        <Text {...type.sub} color={color.muted}>{[line, phase].filter(Boolean).join(' · ')}</Text>
      </View>
    </Accessible>
  )
}

export function Plan({ id, connection, plans, actions, onBack }: { id: string; connection: Connection; plans: Plans; actions: Actions; onBack: () => void }) {
  const safe = useSafeAreaInsets()
  const inset = useKeyboardInset()
  const link = useSyncExternalStore(connection.subscribe, connection.link)
  const plan = useSyncExternalStore(plans.subscribe, () => plans.detail(id))
  const failed = useSyncExternalStore(plans.subscribe, () => plans.error(id))
  const drafts = useRef(new Map<string, string>())
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map())
  const [phases, setPhases] = useState<ReadonlySet<number>>(new Set())
  const [tasks, setTasks] = useState<ReadonlySet<string>>(new Set())
  const [focused, setFocused] = useState<string | null>(null)
  const live = link === 'live'
  const current = plan?.phase?.n
  const answering = inset > 0 && plan?.waiting.some((question) => question.id === focused) ? focused : null

  useEffect(() => {
    plans.open(id)
    return () => plans.close(id)
  }, [id, plans])

  useEffect(() => {
    if (current !== undefined) setPhases((open) => new Set([...open, current]))
  }, [current])

  const send = async (qid: string) => {
    BDChrome.haptic('light')
    void Keyboard.dismiss()
    setErrors((known) => new Map([...known].filter(([key]) => key !== qid)))
    const result = await plans.answer(id, qid, drafts.current.get(qid) ?? '')
    if (result.ok) drafts.current.delete(qid)
    else setErrors((known) => new Map([...known, [qid, result.error]]))
  }

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1, paddingBottom: inset > 0 ? safe.bottom + inset : 0 }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: safe.top + TITLE_INSET, paddingLeft: safe.left + space.md, paddingRight: safe.right + space.md, paddingBottom: safe.bottom + space.xl, gap: space.sm }}>
          {!plan && !live && <Notice words="No connection to the server" />}
          {!plan && live && !failed && <Notice words="Loading the plan…" busy />}
          {live && failed && <Notice words={failed} retry={() => void plans.refresh()} />}
          {plan && (
            <>
              {!answering && <Head plan={plan} />}
              {!live && <Text {...type.sub} color={color.amber} layout={{ paddingHorizontal: space.xs }}>No connection. This is what was loaded before.</Text>}
              {!answering && plan.waiting.length > 0 && <SectionLabel title="Open questions" inset={space.xs} />}
              {plan.waiting.filter((question) => !answering || question.id === answering).map((question) => (
                <Question
                  key={question.id}
                  question={question}
                  actions={actions}
                  draft={drafts.current.get(question.id) ?? ''}
                  error={errors.get(question.id) ?? null}
                  live={live}
                  onText={(text) => drafts.current.set(question.id, text)}
                  onFocusChange={(has) => setFocused((known) => (has ? question.id : known === question.id ? null : known))}
                  onSend={() => void send(question.id)}
                />
              ))}
              {answering ? (
                <PillButton title="Show the whole plan" kind="ghost" size={44} onPress={() => void Keyboard.dismiss()} />
              ) : (
                <>
                  <SectionLabel title="Phases" inset={space.xs} />
                  {plan.phases.map((phase) => (
                    <Phase
                      key={phase.n}
                      phase={phase}
                      open={phases.has(phase.n)}
                      tasks={tasks}
                      actions={actions}
                      onToggle={() => setPhases((open) => toggled(open, phase.n))}
                      onTask={(task) => setTasks((open) => toggled(open, task))}
                    />
                  ))}
                </>
              )}
            </>
          )}
        </ScrollViewContent>
      </ScrollView>
      <TopItems screen="other">
        <IconButton icon="back" label="Back" onPress={onBack} />
      </TopItems>
    </View>
  )
}
