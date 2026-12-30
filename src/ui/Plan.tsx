import { useEffect, useState, useSyncExternalStore, type ComponentProps } from 'react'
import { Accessible, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import type { Connection, PlanDetail, PlanPhase, PlanQuestion, PlanTask, PlanTaskStatus } from '../core/contract'
import { blocksOf } from '../core/markdown'
import type { Plans } from '../core/plans'
import { Icon, IconButton, PillButton, SectionLabel, TITLE_INSET, TopItems } from './kit'
import { isFinished, Notice, planData, planTitle } from './Plans'
import { BlockView } from './rows/Blocks'
import { Press } from './rows/parts'
import { weight } from './rows/tokens'
import { color, radius, space, type } from './theme'

const MARK = 18

const panel = { background: color.surface, borderColor: color.line, cornerRadius: radius.card }

const SEGMENT: Record<PlanTaskStatus, string> = { todo: color.panel2, doing: color.cyan, done: color.green, blocked: color.amber, failed: color.red, skipped: color.panel2 }
const TITLE: Record<PlanTaskStatus, string> = { todo: color.muted, doing: color.text, done: color.dim, blocked: color.text, failed: color.text, skipped: color.dim }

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
  const doing = task.status === 'doing'
  const side = doing ? space.md : space.lg
  return (
    <View style={{ background: doing ? color.surface3 : 'transparent', cornerRadius: doing ? radius.field : 0 }} layout={{ marginHorizontal: doing ? space.xs : 0, overflow: 'hidden' }}>
      <Accessible label={[task.id, task.title, task.status, task.model, open ? 'shown' : 'hidden'].filter(Boolean).join(', ')} role="button" ripple={color.ripple}>
        <Press onTap={onToggle} layout={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: side, paddingVertical: space.sm }}>
          <Mark status={task.status} />
          {mono(task.id, color.muted)}
          <Text {...type.callout} fontWeight={weight(doing ? 'semibold' : 'regular')} color={TITLE[task.status]} layout={{ flex: 1 }}>{task.title}</Text>
          {task.model ? <Text {...type.caption} fontWeight="regular" color={color.dim} numberOfLines={1} iosRenderer="core-text">{task.model}</Text> : null}
        </Press>
      </Accessible>
      {open && (
        <View layout={{ paddingHorizontal: side, paddingBottom: space.md, gap: space.sm }}>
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
    <View style={panel} layout={{ borderWidth: 1, paddingBottom: open ? space.xs : 0, overflow: 'hidden' }}>
      <Accessible label={`${title}, ${phase.done} of ${phase.total} done, ${open ? 'shown' : 'hidden'}`} role="button" ripple={color.ripple}>
        <Press onTap={onToggle} layout={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
          <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Text {...type.rowTitle} color={color.text} layout={{ flexShrink: 1 }}>{title}</Text>
            {phase.total > 0 && phase.done >= phase.total && <Icon name="check" size={16} color={color.green} />}
          </View>
          {mono(`${phase.done}/${phase.total}`, color.dim)}
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={16} color={color.dim} />
        </Press>
      </Accessible>
      {open && phase.tasks.map((task) => <Task key={task.id} task={task} open={tasks.has(task.id)} actions={actions} onToggle={() => onTask(task.id)} />)}
    </View>
  )
}

function QuestionRow({ id, plans, question, first, onOpen }: { id: string; plans: Plans; question: PlanQuestion; first: boolean; onOpen: () => void }) {
  const answer = useSyncExternalStore(plans.subscribe, () => plans.draft(id, question.id).trim())
  const failure = useSyncExternalStore(plans.subscribe, () => plans.failure(id, question.id))
  return (
    <View>
      {!first && <View style={{ background: color.line }} layout={{ height: 1 }} />}
      <Accessible label={[question.q, answer ? `your answer: ${answer}` : 'no answer yet', failure].filter(Boolean).join(', ')} role="button" ripple={color.ripple}>
        <Press onTap={onOpen} layout={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md }}>
          <Mark status={answer ? 'done' : 'todo'} />
          <View layout={{ flex: 1, gap: 2 }}>
            <Text {...type.callout} color={color.text} numberOfLines={2}>{question.q}</Text>
            {answer ? <Text {...type.sub} color={color.muted} numberOfLines={1}>{answer}</Text> : null}
            {failure ? <Text {...type.sub} color={color.amber}>{failure}</Text> : null}
          </View>
          <Icon name="chevron-right" size={16} color={color.dim} />
        </Press>
      </Accessible>
    </View>
  )
}

function Segments({ plan }: { plan: PlanDetail }) {
  const apart = plan.total <= 40
  return (
    <View layout={{ flex: 1, flexDirection: 'row', gap: apart ? 3 : 1 }}>
      {plan.phases.flatMap((phase, i) => [
        ...(apart && i > 0 ? [<View key={`gap${phase.n}`} layout={{ width: 2 }} />] : []),
        ...phase.tasks.map((task) => <View key={task.id} style={{ background: SEGMENT[task.status], cornerRadius: radius.pill }} layout={{ flex: 1, height: 4 }} />),
      ])}
    </View>
  )
}

function Head({ plan }: { plan: PlanDetail }) {
  const { line, count } = planData(plan, { open: () => {}, first: true, last: true })
  const phase = !isFinished(plan) && plan.phase?.name ? plan.phase.name : ''
  return (
    <Accessible label={[planTitle(plan), line, phase, `${count} tasks done`].filter(Boolean).join(', ')} role="header">
      <View layout={{ paddingHorizontal: space.xs, gap: space.sm }}>
        <Text {...type.title} color={color.text}>{planTitle(plan)}</Text>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Segments plan={plan} />
          {mono(count, color.dim)}
        </View>
        <Text {...type.sub} color={color.muted}>{[line, phase].filter(Boolean).join(' · ')}</Text>
      </View>
    </Accessible>
  )
}

export function Plan({ id, connection, plans, actions, onBack, onQuestions }: { id: string; connection: Connection; plans: Plans; actions: Actions; onBack: () => void; onQuestions: (question?: string) => void }) {
  const safe = useSafeAreaInsets()
  const link = useSyncExternalStore(connection.subscribe, connection.link)
  const plan = useSyncExternalStore(plans.subscribe, () => plans.detail(id))
  const failed = useSyncExternalStore(plans.subscribe, () => plans.error(id))
  const [phases, setPhases] = useState<ReadonlySet<number>>(new Set())
  const [tasks, setTasks] = useState<ReadonlySet<string>>(new Set())
  const live = link === 'live'
  const current = plan?.phase?.n
  const left = (plan?.waiting.length ?? 0) - useSyncExternalStore(plans.subscribe, () => plans.answered(id))

  useEffect(() => {
    plans.open(id)
    return () => plans.close(id)
  }, [id, plans])

  useEffect(() => {
    if (current !== undefined) setPhases((open) => new Set([...open, current]))
  }, [current])

  return (
    <View style={{ background: color.bg }} layout={{ flex: 1 }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingTop: safe.top + TITLE_INSET, paddingLeft: safe.left + space.md, paddingRight: safe.right + space.md, paddingBottom: safe.bottom + space.xl, gap: space.sm }}>
          {!plan && !live && <Notice words="No connection to the server" />}
          {!plan && live && !failed && <Notice words="Loading the plan…" busy />}
          {live && failed && <Notice words={failed} retry={() => void plans.refresh()} />}
          {plan && (
            <>
              <Head plan={plan} />
              {!live && <Text {...type.sub} color={color.amber} layout={{ paddingHorizontal: space.xs }}>No connection. This is what was loaded before.</Text>}
              {plan.waiting.length > 0 && (
                <>
                  <SectionLabel title="Open questions" inset={space.xs} />
                  <View style={panel} layout={{ borderWidth: 1, overflow: 'hidden' }}>
                    {plan.waiting.map((question, i) => <QuestionRow key={question.id} id={id} plans={plans} question={question} first={i === 0} onOpen={() => onQuestions(question.id)} />)}
                  </View>
                  <PillButton title={left === 0 ? 'Look at the answers' : left < plan.waiting.length ? `Continue, ${left} left` : left === 1 ? 'Answer the question' : `Answer ${left} questions`} kind="primary" size={44} onPress={() => onQuestions()} />
                </>
              )}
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
        </ScrollViewContent>
      </ScrollView>
      <TopItems>
        <IconButton icon="back" label="Back" onPress={onBack} />
      </TopItems>
    </View>
  )
}
