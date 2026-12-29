import { Accessible } from 'app-bdchrome'
import { Platform } from 'nitro-ui-core'
import { Text, View, type ViewProps } from 'nitro-ui-renderer'
import type { EventRow, FoldRow, UserRow } from '../../core/contract'
import { blocksOf } from '../../core/markdown'
import { Icon } from '../kit'
import type { RowActions } from './actions'
import { BlockView, copy, Machine, partAfter, RowButton } from './Blocks'
import { useCurrentHit } from './found'
import { Mono, Panel, Press } from './parts'
import { color, radius, space, textScale, TOUCH, type } from './tokens'
import { folds, useOpen } from './useOpen'

const tightCorner: NonNullable<ViewProps['style']> = Platform.OS === 'android' ? { maskedCorners: ['topLeft', 'topRight', 'bottomLeft'] } : {}

const clock = (ts: number | null): string => (ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')

export function Bubble({ id, text, actions, fill = color.user, edge = color.userEdge, faded }: { id: string; text: string; actions: RowActions; fill?: string; edge?: string; faded?: boolean }) {
  const blocks = blocksOf(text)
  const width = blocks.some((b) => b.kind === 'image') ? { width: '84%' } as const : { maxWidth: '84%' } as const
  return (
    <Press onHold={() => copy(actions, text)} layout={{ alignSelf: 'flex-end', ...width, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1 }} style={{ background: fill, borderColor: edge, cornerRadius: radius.bubble, ...tightCorner }}>
      <View layout={{ gap: space.xs }} style={{ opacity: faded ? 0.75 : 1 }}>
        {blocks.map((b, i) => <BlockView key={i} id={`${id}:${i}`} block={b} actions={actions} part={partAfter(0, blocks.slice(0, i))} />)}
      </View>
    </Press>
  )
}

export function User({ id, data, actions }: { id: string; data: UserRow; actions: RowActions }) {
  const note = [data.queued ? 'Steer' : '', clock(data.ts)].filter(Boolean).join(' · ')
  return (
    <View layout={{ gap: space.xs }}>
      <Bubble id={id} text={data.text} actions={actions} />
      {note ? (
        <View layout={{ alignSelf: 'flex-end', paddingRight: space.xs }}>
          <Machine text={note} font={type.monoXs} />
        </View>
      ) : null}
    </View>
  )
}

export function Fold({ data }: { data: FoldRow }) {
  return (
    <View layout={{ paddingBottom: space.xs, gap: space.xs }}>
      <Accessible label={`${data.label}, ${data.open ? 'expanded' : 'collapsed'}`} role="button" ripple={color.ripple} style={{ cornerRadius: radius.md }}>
        <Press onTap={() => folds.toggle(data.id)} layout={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text {...type.sub} color={color.muted} layout={{ flexShrink: 1 }}>{data.label}</Text>
          <Icon name={data.open ? 'chevron-down' : 'chevron-right'} size={14} color={color.muted} />
        </Press>
      </Accessible>
      <View style={{ background: color.line }} layout={{ height: 1 }} />
    </View>
  )
}

export function Event({ id, data, actions }: { id: string; data: EventRow; actions: RowActions }) {
  const [open, toggle] = useOpen(id)
  const hit = useCurrentHit()
  const shown = open || hit?.part === 1
  if (data.tone === 'shell') {
    return (
      <View layout={{ alignSelf: 'stretch', gap: space.xs }}>
        <Panel>
          <Press onHold={() => copy(actions, data.text)}>
            <Mono text={data.text} part={0} />
          </Press>
          {shown ? <Mono text={data.out} color={color.muted} part={1} /> : null}
        </Panel>
        {data.out ? (
          <View layout={{ alignItems: 'flex-start' }}>
            <RowButton title={shown ? 'Hide output' : 'Output'} tint={color.dim} onTap={toggle} />
          </View>
        ) : null}
      </View>
    )
  }
  const failed = data.tone === 'error'
  const tint = failed ? color.red : color.dim
  return (
    <Press onHold={() => copy(actions, data.text)} layout={{ flexDirection: 'row', gap: 6 }}>
      <View layout={{ height: type.monoSm.lineHeight * textScale(), justifyContent: 'center' }}>
        <Icon name={failed ? 'alert' : data.text.startsWith('you stopped') ? 'stop' : 'clock'} size={12} color={tint} />
      </View>
      <View layout={{ flexShrink: 1 }}>
        <Machine text={data.text} suffix={data.ts ? ` · ${clock(data.ts)}` : ''} tint={tint} part={0} />
      </View>
    </Press>
  )
}
