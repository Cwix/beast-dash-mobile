import { useEffect, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import type { EndRow, EventRow, OutboxRow, UserRow } from '../../core/contract'
import { blocksOf } from '../../core/markdown'
import { durationText } from '../../core/rows'
import type { RowActions } from './actions'
import { BlockView } from './Blocks'
import { Button, Label, Mono, Panel, Press } from './parts'
import { color, radius, size, space } from './tokens'
import { useOpen } from './useOpen'

const clock = (ts: number | null): string => (ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')

function Bubble({ id, text, note, faded, actions }: { id: string; text: string; note: string; faded?: boolean; actions: RowActions }) {
  return (
    <Press onHold={() => actions.copy(text)} layout={{ alignSelf: 'flex-end', maxWidth: '84%', paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.xs, borderWidth: 1 }} style={{ background: color.panel2, borderColor: color.line, cornerRadius: radius.lg, opacity: faded ? 0.65 : 1 }}>
      {blocksOf(text).map((b, i) => <BlockView key={i} id={`${id}:${i}`} block={b} actions={actions} />)}
      {note ? (
        <View layout={{ alignSelf: 'flex-end' }}>
          <Label fontSize={size.xxs}>{note}</Label>
        </View>
      ) : null}
    </Press>
  )
}

export function User({ id, data, actions }: { id: string; data: UserRow; actions: RowActions }) {
  return <Bubble id={id} text={data.text} note={[data.queued ? 'Steer' : '', clock(data.ts)].filter(Boolean).join(' · ')} actions={actions} />
}

export function Event({ id, data, actions }: { id: string; data: EventRow; actions: RowActions }) {
  const [open, toggle] = useOpen(id)
  if (data.tone === 'shell') {
    return (
      <View layout={{ alignSelf: 'stretch', gap: space.xs }}>
        <Panel>
          <Press onHold={() => actions.copy(data.text)}>
            <Mono text={data.text} fontSize={size.xs} />
          </Press>
          {open ? <Mono text={data.out} fontSize={size.xs} tint={color.muted} /> : null}
        </Panel>
        {data.out ? <Button title={open ? 'Hide output' : 'Output'} tint={color.dim} onTap={toggle} /> : null}
      </View>
    )
  }
  return (
    <Press onHold={() => actions.copy(data.text)} layout={{ alignSelf: 'center', maxWidth: '92%', paddingHorizontal: space.md, paddingVertical: space.xs }} style={{ background: color.fill, cornerRadius: radius.lg }}>
      <Label tint={data.tone === 'error' ? color.red : color.muted}>{[data.text, clock(data.ts)].filter(Boolean).join('  ')}</Label>
    </Press>
  )
}

const states = { sending: 'sending…', sent: 'sent', failed: 'not sent', unconfirmed: 'Not confirmed' }

export function Outbox({ id, data, actions }: { id: string; data: OutboxRow; actions: RowActions }) {
  const { item } = data
  if (data.from === 'queued') {
    return (
      <View layout={{ gap: space.xs }}>
        <Bubble id={id} text={item.text} note="queued" faded actions={actions} />
        {data.item.from === 'schedule' ? (
          <View layout={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Button title="Send now" onTap={() => actions.sendQueued(data.item.id)} />
            <Button title="Edit" onTap={() => actions.editQueued(data.item)} />
            <Button title="Remove" tint={color.red} onTap={() => actions.dequeue(data.item.id)} />
          </View>
        ) : null}
      </View>
    )
  }
  const { state, error } = data.item
  return (
    <View layout={{ gap: space.xs }}>
      <Bubble id={id} text={item.text} note={[states[state], error].filter(Boolean).join(' · ')} faded actions={actions} />
      {state === 'unconfirmed' ? (
        <View layout={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Button title="Send again" onTap={() => actions.sendAgain(data.item)} />
          <Button title="Discard" tint={color.red} onTap={() => actions.discard(data.item)} />
        </View>
      ) : null}
    </View>
  )
}

export function End({ data }: { data: EndRow }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!data.working) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [data.working, data.since])
  if (!data.working) return <View layout={{ height: space.sm }} />
  return (
    <View layout={{ paddingVertical: space.sm }}>
      <Label tint={color.cyan}>{data.since ? `working · ${durationText(Math.max(0, now - data.since))}` : 'working…'}</Label>
    </View>
  )
}
