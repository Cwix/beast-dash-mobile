import type { ReactNode } from 'react'
import { View, type ListRenderers } from 'nitro-ui-renderer'
import type { Block, Row, RowData } from '../../core/contract'
import { copyTextOf } from '../../core/rows'
import type { RowActions } from './actions'
import { BlockView, copy } from './Blocks'
import { End } from './End'
import { Outbox } from './Messages'
import { Press } from './parts'
import { space } from './tokens'
import { Tools } from './Tools'
import { Event, Fold, User } from './Turns'

export type { RowActions } from './actions'

const framed = (children: ReactNode, gap: number = space.xs) => <View layout={{ paddingHorizontal: space.lg, paddingVertical: gap }}>{children}</View>

export function rowRenderers(actions: RowActions): ListRenderers<RowData> {
  const held = ({ key, data }: { key: string; data: Block }, top: number, bottom: number = top) => (
    <Press key={key} onHold={() => copy(actions, copyTextOf({ key, kind: data.kind, hash: '', data } as Row))} layout={{ paddingHorizontal: space.lg, paddingTop: top, paddingBottom: bottom }}>
      <BlockView id={key} block={data} actions={actions} part={0} />
    </Press>
  )
  const text = ({ item }: { item: { key: string; data: Block } }) => held(item, 5)
  const framedBlock = ({ item }: { item: { key: string; data: Block } }) => held(item, 6)
  return {
    user: ({ item }) => framed(<User key={item.key} id={item.key} data={item.data} actions={actions} />, space.sm),
    para: text,
    heading: ({ item }) => held(item, 14, space.xs),
    list: ({ item }) => held(item, 1),
    quote: text,
    code: framedBlock,
    table: framedBlock,
    image: ({ item }) => framed(<BlockView key={item.key} id={item.key} block={item.data} actions={actions} />, 6),
    show: ({ item }) => framed(<BlockView key={item.key} id={item.key} block={item.data} actions={actions} />, 6),
    divider: ({ item }) => held(item, 0),
    fold: ({ item }) => framed(<Fold key={item.key} data={item.data} />, 0),
    tools: ({ item }) => framed(<Tools key={item.key} id={item.key} data={item.data} actions={actions} />, 0),
    event: ({ item }) => framed(<Event key={item.key} id={item.key} data={item.data} actions={actions} />, 6),
    ask: ({ item }) => <View layout={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>{actions.renderAsk(item.data)}</View>,
    outbox: ({ item }) => framed(<Outbox key={item.key} id={item.key} data={item.data} actions={actions} />, space.sm),
    end: ({ item }) => framed(<End key={item.key} data={item.data} actions={actions} />, 0),
  }
}
