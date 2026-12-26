import { useEffect, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import type { Hunk, ToolDetail, ToolsRow, ToolStep } from '../../core/contract'
import { blocksOf } from '../../core/markdown'
import { groupSummary, toolLook, type ToolCat } from '../../core/rows'
import type { RowActions } from './actions'
import { BlockView } from './Blocks'
import { Button, Label, Mono, Panel, Press } from './parts'
import { color, size, space, TOUCH } from './tokens'
import { useOpen } from './useOpen'

const DETAIL_LINES = 300
const DETAILS = 64

const glyph: Record<ToolCat, string> = { cmd: '$', read: '◱', edit: '✎', search: '⌕', agent: '✦', web: '↗', other: '⚙' }

const running = (t: ToolStep) => !t.done && !t.stale

const details = new Map<string, ToolDetail>()

const capped = (text: string): string => {
  const lines = text.split('\n')
  return lines.length > DETAIL_LINES ? `${lines.slice(0, DETAIL_LINES).join('\n')}\n…` : text
}

const tintOf = (sign: string) => (sign === '+' ? color.green : sign === '-' ? color.red : color.muted)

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

function Output({ text, tint = color.muted }: { text: string; tint?: string }) {
  return (
    <Panel>
      <Mono text={capped(text)} fontSize={size.xs} tint={tint} />
    </Panel>
  )
}

function Detail({ id, detail, actions }: { id: string; detail: ToolDetail; actions: RowActions }) {
  if (detail.name === 'Bash' || detail.name === 'PowerShell') {
    return (
      <View layout={{ gap: space.xs }}>
        <Output text={`$ ${detail.cmd ?? ''}`} tint={color.text} />
        {detail.out ? <Output text={detail.out} /> : <Label>{detail.done ? 'no output' : 'running…'}</Label>}
      </View>
    )
  }
  if (detail.hunks) {
    return (
      <View layout={{ gap: space.xs }}>
        {detail.file ? <Label lines={1}>{detail.file}</Label> : null}
        <Panel>
          {parts(detail.hunks).map((p, i) => <Mono key={i} text={p.text} fontSize={size.xs} tint={tintOf(p.sign)} />)}
        </Panel>
        {detail.more ? <Label>… more changes not shown</Label> : null}
        {detail.out ? <Output text={detail.out} tint={color.text} /> : null}
      </View>
    )
  }
  if (detail.name === 'Agent' || detail.name === 'Task') {
    return (
      <View layout={{ gap: space.xs }}>
        {detail.prompt ? <Output text={detail.prompt} /> : null}
        {detail.out ? blocksOf(capped(detail.out)).map((b, i) => <BlockView key={i} id={`${id}:${i}`} block={b} actions={actions} />) : <Label>working…</Label>}
      </View>
    )
  }
  if (detail.qa) return <Answers items={detail.qa.map(x => ({ q: x.q, a: x.a || '—' }))} />
  return (
    <View layout={{ gap: space.xs }}>
      {detail.input && detail.input !== '{}' ? <Output text={detail.input} /> : null}
      {detail.out ? <Output text={detail.out} /> : detail.image ? <Label>image</Label> : null}
    </View>
  )
}

function Loaded({ step, actions }: { step: ToolStep; actions: RowActions }) {
  const [detail, setDetail] = useState<ToolDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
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
  }, [step.id, step.done])
  if (detail?.id !== step.id) return <Label>{error ?? 'loading…'}</Label>
  return <Detail id={step.id} detail={detail} actions={actions} />
}

function Line({ icon, label, sub, meta, tint, onTap, onHold }: { icon: string; label: string; sub?: string; meta?: string; tint: string; onTap: () => void; onHold: () => void }) {
  return (
    <Press onTap={onTap} onHold={onHold} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: TOUCH }}>
      <Label fontSize={size.sm}>{icon}</Label>
      <View layout={{ flex: 1 }}>
        <Label fontSize={size.md} tint={tint} lines={1}>{label}</Label>
        {sub ? <Label fontSize={size.xs} lines={1}>{sub}</Label> : null}
      </View>
      {meta ? <Label fontSize={size.xs} lines={1}>{meta}</Label> : null}
    </Press>
  )
}

function Tool({ step, actions }: { step: ToolStep; actions: RowActions }) {
  const [open, toggle] = useOpen(`tool:${step.id}`)
  const look = toolLook(step)
  const changed = [step.add ? `+${step.add}` : '', step.del ? `−${step.del}` : ''].filter(Boolean).join(' ')
  const meta = [changed, look.meta, step.error ? '✕' : running(step) ? '…' : ''].filter(Boolean).join(' · ')
  return (
    <View>
      <Line icon={glyph[look.cat]} label={look.label} sub={look.sub} meta={meta} tint={step.error ? color.red : running(step) ? color.text : color.muted} onTap={toggle} onHold={() => actions.copy(step.cmd || look.label)} />
      {open ? <Loaded step={step} actions={actions} /> : null}
    </View>
  )
}

function Answers({ items }: { items: { q: string; a: string }[] }) {
  return (
    <Panel background={color.panel}>
      <View layout={{ padding: space.md, gap: space.sm }}>
        {items.map((x, i) => (
          <View key={i}>
            <Label fontSize={size.md} tint={color.text} weight="semibold">{x.q}</Label>
            <Label fontSize={size.md} tint={color.amber}>{x.a}</Label>
          </View>
        ))}
      </View>
    </Panel>
  )
}

function Todos({ todos }: { todos: NonNullable<ToolStep['todos']> }) {
  return (
    <Panel background={color.panel}>
      <View layout={{ padding: space.md, gap: space.xs }}>
        {todos.map((t, i) => (
          <View key={i} layout={{ flexDirection: 'row', gap: space.sm }}>
            <Label fontSize={size.md} tint={t.s === 'completed' ? color.green : color.cyan}>{t.s === 'completed' ? '✓' : t.s === 'in_progress' ? '→' : '○'}</Label>
            <Label fontSize={size.md} tint={t.s === 'completed' ? color.dim : t.s === 'in_progress' ? color.text : color.muted}>{t.c}</Label>
          </View>
        ))}
      </View>
    </Panel>
  )
}

export function Tools({ id, data, actions }: { id: string; data: ToolsRow; actions: RowActions }) {
  const [open, toggle] = useOpen(id)
  const [first] = data.steps
  if (!first) return null
  if (data.steps.length === 1) {
    if (first.name === 'AskUserQuestion') return <Answers items={(first.qs ?? []).map((q, i) => ({ q, a: first.answers ? first.answers[i] || '—' : first.done ? '—' : 'waiting for your answer…' }))} />
    if (first.name === 'TodoWrite' && first.todos) return <Todos todos={first.todos} />
    return <Tool key={first.id} step={first} actions={actions} />
  }
  const current = data.live ? data.steps.filter(running).pop() : undefined
  const failed = data.steps.some(t => t.error)
  return (
    <View>
      <Line icon="≡" label={groupSummary(data.steps)} sub={current ? toolLook(current).label : ''} meta={`${data.steps.length} steps${failed ? ' · ✕' : ''}${data.live ? ' · …' : ''}`} tint={data.live ? color.text : color.muted} onTap={toggle} onHold={() => actions.copy(data.steps.map(t => t.cmd || toolLook(t).label).join('\n'))} />
      {open ? (
        <View layout={{ marginLeft: space.md, paddingLeft: space.sm }}>
          {data.steps.map(step => <Tool key={step.id} step={step} actions={actions} />)}
          <Button title="Close" tint={color.dim} onTap={toggle} />
        </View>
      ) : null}
    </View>
  )
}
