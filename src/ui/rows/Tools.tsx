import { useContext, useEffect, useState, type ReactNode } from 'react'
import { Accessible, Shimmer, Spinner } from 'app-bdchrome'
import { Text, View } from 'nitro-ui-renderer'
import type { Hunk, ToolDetail, ToolsRow, ToolStep } from '../../core/contract'
import { blocksOf } from '../../core/markdown'
import { groupSummary, toolLook, type ToolCat } from '../../core/rows'
import { ChatLive } from '../chatChrome'
import type { IconName } from '../icons'
import { Icon, useRowFill } from '../kit'
import type { RowActions } from './actions'
import { BlockView, copy, Machine, RowButton } from './Blocks'
import { useCurrentHit } from './found'
import { Mono, Panel, Press } from './parts'
import { color, radius, space, TOUCH, type, weight } from './tokens'
import { useOpen } from './useOpen'

const DETAIL_LINES = 300
const CUT_LINES = 40
const DETAILS = 64
const STEP_INDENT = 26

const toolIcons: Record<ToolCat, IconName> = { cmd: 'terminal', read: 'read', edit: 'pencil', search: 'search', agent: 'agent', web: 'globe', other: 'tool' }

const catOrder: ToolCat[] = ['cmd', 'edit', 'read', 'search', 'agent', 'web']

const diffFills: Record<string, string> = { '+': color.diffAdded, '-': color.diffRemoved }

const running = (t: ToolStep) => !t.done && !t.stale

const details = new Map<string, ToolDetail>()

const capped = (text: string): string => {
  const lines = text.split('\n')
  return lines.length > DETAIL_LINES ? `${lines.slice(0, DETAIL_LINES).join('\n')}\n…` : text
}

function parts(hunks: Hunk[]): { sign: string; text: string }[] {
  const out: { sign: string; text: string }[] = []
  let left = DETAIL_LINES
  for (const hunk of hunks) {
    const from = out.length
    for (const l of hunk.lines.slice(0, left)) {
      const sign = l[0] === '+' || l[0] === '-' ? l[0] : ' '
      const last = out.length > from ? out[out.length - 1] : undefined
      if (last?.sign === sign) last.text += `\n${l}`
      else out.push({ sign, text: l })
    }
    left = Math.max(0, left - hunk.lines.length)
  }
  return out
}

function Note({ text, tint = color.dim, lines }: { text: string; tint?: string; lines?: number }) {
  return <Text {...type.sub} color={tint} numberOfLines={lines ?? 0} ellipsizeMode="tail">{text}</Text>
}

function Output({ id, text, tint = color.muted }: { id: string; text: string; tint?: string }) {
  const [all, toggle] = useOpen(`all:${id}`)
  const shown = capped(text)
  const lines = shown.split('\n')
  const cut = !all && lines.length > CUT_LINES
  return (
    <>
      <Mono text={cut ? lines.slice(0, CUT_LINES).join('\n') : shown} color={tint} />
      {cut ? <RowButton title={`Show ${lines.length - CUT_LINES} more lines`} onTap={toggle} /> : null}
    </>
  )
}

function Detail({ id, detail, actions }: { id: string; detail: ToolDetail; actions: RowActions }) {
  if (detail.name === 'Bash' || detail.name === 'PowerShell') {
    return (
      <View layout={{ gap: space.xs }}>
        <Panel>
          <Output id={`${id}:cmd`} text={`$ ${detail.cmd ?? ''}`} tint={color.text} />
          {detail.out ? <Output id={`${id}:out`} text={detail.out} /> : null}
        </Panel>
        {detail.out ? null : <Note text={detail.done ? 'no output' : 'running…'} />}
      </View>
    )
  }
  if (detail.hunks) {
    return (
      <View layout={{ gap: space.xs }}>
        {detail.file ? <Note text={detail.file} lines={1} /> : null}
        <Panel>
          {parts(detail.hunks).map((p, i) => (
            <View key={i} style={{ background: diffFills[p.sign] }}>
              <Mono text={p.text} color={p.sign === ' ' ? color.muted : color.text} />
            </View>
          ))}
        </Panel>
        {detail.more ? <Note text="… more changes not shown" /> : null}
        {detail.out ? (
          <Panel>
            <Output id={`${id}:out`} text={detail.out} tint={color.text} />
          </Panel>
        ) : null}
      </View>
    )
  }
  if (detail.name === 'Agent' || detail.name === 'Task') {
    return (
      <View layout={{ gap: space.xs }}>
        {detail.prompt ? (
          <Panel>
            <View layout={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
              <Note text={capped(detail.prompt)} tint={color.muted} />
            </View>
          </Panel>
        ) : null}
        {detail.out ? blocksOf(capped(detail.out)).map((b, i) => <BlockView key={i} id={`${id}:${i}`} block={b} actions={actions} fontSize={type.sub.fontSize} />) : <Note text="working…" />}
      </View>
    )
  }
  if (detail.qa) return <Answers items={detail.qa.map(x => ({ q: x.q, a: x.a || '—' }))} />
  return (
    <View layout={{ gap: space.xs }}>
      {detail.input && detail.input !== '{}' ? (
        <Panel>
          <Output id={`${id}:in`} text={detail.input} />
        </Panel>
      ) : null}
      {detail.out ? (
        <Panel>
          <Output id={`${id}:out`} text={detail.out} />
        </Panel>
      ) : detail.image ? <Note text="image" /> : null}
    </View>
  )
}

function Loaded({ step, actions }: { step: ToolStep; actions: RowActions }) {
  const [detail, setDetail] = useState<ToolDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    const known = details.get(step.id)
    setDetail(known ?? null)
    setError(null)
    if (!known?.done) {
      actions.toolDetail(step.id).then(
        d => {
          details.set(step.id, d)
          if (details.size > DETAILS) details.delete(details.keys().next().value!)
          if (current) setDetail(d)
        },
        (e: Error) => {
          if (current) setError(e.message)
        },
      )
    }
    return () => {
      current = false
    }
  }, [step.id, step.done, attempt])
  if (detail?.id === step.id) return <Detail id={step.id} detail={detail} actions={actions} />
  if (error === null) {
    return (
      <View layout={{ minHeight: TOUCH, alignItems: 'flex-start', justifyContent: 'center' }}>
        <Accessible label="Loading" role="image">
          <Spinner color={color.dim} size={14} lineWidth={2} animating />
        </Accessible>
      </View>
    )
  }
  return (
    <View layout={{ alignItems: 'flex-start' }}>
      <Note text="Couldn't load the details" tint={color.red} />
      <Note text={error} />
      <RowButton title="Try again" onTap={() => setAttempt(attempt + 1)} />
    </View>
  )
}

const sweepBox = { flexShrink: 1, minWidth: 0 } as const

function Words({ icon, label, iconTint, tint }: { icon: IconName; label: string; iconTint: string; tint: string }) {
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View layout={{ width: 16, alignItems: 'center' }}>
        <Icon name={icon} size={16} color={iconTint} />
      </View>
      <Text {...type.callout} color={tint} numberOfLines={1} iosRenderer="core-text" ellipsizeMode="tail" layout={{ flexShrink: 1 }}>{label}</Text>
    </View>
  )
}

function Line({ icon, label, meta, open, tint, iconTint = color.dim, sweeping, spoken, inset, found, onTap, onHold }: { icon: IconName; label: string; meta: string; open: boolean; tint: string; iconTint?: string; sweeping: boolean; spoken: string; inset?: number; found?: boolean; onTap: () => void; onHold: () => void }) {
  const { fill, holds } = useRowFill()
  const words = <Words icon={icon} label={label} iconTint={iconTint} tint={tint} />
  return (
    <Accessible label={spoken} role="button" ripple={color.ripple} style={{ cornerRadius: radius.md }}>
      <View gestureRecognizers={holds} style={{ background: found ? color.found : fill, cornerRadius: radius.md }}>
        <Press onTap={onTap} onHold={onHold} layout={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: TOUCH, paddingLeft: inset }}>
          {sweeping ? (
            <Shimmer active layout={sweepBox}>
              {words}
              <View layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
                <Words icon={icon} label={label} iconTint={color.text} tint={color.text} />
              </View>
            </Shimmer>
          ) : (
            <View layout={sweepBox}>{words}</View>
          )}
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} color={color.dim} />
          <View layout={{ flex: 1 }} />
          {meta ? <Machine text={meta} /> : null}
        </Press>
      </View>
    </Accessible>
  )
}

function Tool({ step, actions, inset, found }: { step: ToolStep; actions: RowActions; inset?: number; found?: boolean }) {
  const [open, toggle] = useOpen(`tool:${step.id}`)
  const look = toolLook(step)
  const busy = running(step)
  const { connected } = useContext(ChatLive)
  const changed = [step.add ? `+${step.add}` : '', step.del ? `−${step.del}` : ''].filter(Boolean).join(' ')
  const meta = [changed, look.meta, step.error ? '✕' : ''].filter(Boolean).join(' · ')
  return (
    <View>
      <Line
        icon={toolIcons[look.cat]}
        label={look.label}
        meta={meta}
        open={open}
        tint={step.error ? color.red : color.muted}
        iconTint={step.error ? color.red : color.dim}
        sweeping={busy && !step.error && connected}
        spoken={[look.label, changed, look.meta, step.error ? 'Failed' : busy ? 'Working' : ''].filter(Boolean).join(', ')}
        inset={inset}
        found={found}
        onTap={toggle}
        onHold={() => copy(actions, step.cmd || look.label)}
      />
      {open ? (
        <View layout={{ paddingLeft: inset }}>
          <Loaded step={step} actions={actions} />
        </View>
      ) : null}
    </View>
  )
}

function Card({ children, gap }: { children: ReactNode; gap: number }) {
  return (
    <View layout={{ marginVertical: space.xs }}>
      <Panel background={color.surface} corner={radius.field}>
        <View layout={{ padding: space.md, gap }}>{children}</View>
      </Panel>
    </View>
  )
}

function Answers({ items }: { items: { q: string; a: string }[] }) {
  return (
    <Card gap={space.sm}>
      {items.map((x, i) => (
        <View key={i}>
          <Text {...type.callout} fontWeight={weight('semibold')} color={color.text}>{x.q}</Text>
          <Text {...type.callout} color={color.amber}>{x.a}</Text>
        </View>
      ))}
    </Card>
  )
}

function Todos({ todos }: { todos: NonNullable<ToolStep['todos']> }) {
  return (
    <Card gap={space.xs}>
      {todos.map((t, i) => (
        <View key={i} layout={{ flexDirection: 'row', gap: space.sm }}>
          <Text {...type.callout} color={t.s === 'completed' ? color.green : color.cyan} numberOfLines={1} iosRenderer="core-text">{t.s === 'completed' ? '✓' : t.s === 'in_progress' ? '→' : '○'}</Text>
          <Text {...type.callout} color={t.s === 'completed' ? color.dim : t.s === 'in_progress' ? color.text : color.muted} layout={{ flexShrink: 1 }}>{t.c}</Text>
        </View>
      ))}
    </Card>
  )
}

export function Tools({ id, data, actions }: { id: string; data: ToolsRow; actions: RowActions }) {
  const [open, toggle] = useOpen(id)
  const hit = useCurrentHit()
  const { connected } = useContext(ChatLive)
  const shown = open || hit !== null
  const [first] = data.steps
  if (!first) return null
  if (data.steps.length === 1) {
    if (first.name === 'AskUserQuestion') return <Answers items={(first.qs ?? []).map((q, i) => ({ q, a: first.answers ? first.answers[i] || '—' : first.done ? '—' : '…' }))} />
    if (first.name === 'TodoWrite' && first.todos) return <Todos todos={first.todos} />
    return <Tool key={first.id} step={first} actions={actions} found={hit !== null} />
  }
  const current = data.live && !shown ? data.steps.filter(running).pop() : undefined
  const failed = data.steps.some(t => t.error)
  const label = current ? toolLook(current).label : groupSummary(data.steps)
  const count = `${data.steps.length} steps`
  const cats = data.steps.map(t => toolLook(t).cat)
  const cat = current ? toolLook(current).cat : catOrder.find(one => cats.includes(one)) ?? 'other'
  return (
    <View>
      <Line
        icon={toolIcons[cat]}
        label={label}
        meta={failed ? `${count} · ✕` : count}
        open={shown}
        tint={failed ? color.red : color.muted}
        iconTint={failed ? color.red : color.dim}
        sweeping={!!current && connected}
        spoken={[label, count, failed ? 'Failed' : '', data.live ? 'Working' : ''].filter(Boolean).join(', ')}
        onTap={toggle}
        onHold={() => copy(actions, data.steps.map(t => t.cmd || toolLook(t).label).join('\n'))}
      />
      {shown ? (
        <View>
          {data.steps.map((step, i) => <Tool key={step.id} step={step} actions={actions} inset={STEP_INDENT} found={hit?.part === i} />)}
          <View layout={{ alignItems: 'flex-start' }}>
            <RowButton title="Close" tint={color.dim} onTap={toggle} />
          </View>
        </View>
      ) : null}
    </View>
  )
}
