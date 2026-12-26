import type { ReactNode } from 'react'
import { View, type ListRenderers } from 'nitro-ui-renderer'
import type { Block, Row, RowData } from '../../core/contract'
import { copyTextOf } from '../../core/rows'
import type { RowActions } from './actions'
import { BlockView } from './Blocks'
import { End, Event, Outbox, User } from './Messages'
import { Press } from './parts'
import { space } from './tokens'
import { Tools } from './Tools'

export type { RowActions } from './actions'

const framed = (children: ReactNode, gap: number = space.xs) => <View layout={{ paddingHorizontal: space.lg, paddingVertical: gap }}>{children}</View>

export function rowRenderers(actions: RowActions): ListRenderers<RowData> {
  const held = ({ key, data }: { key: string; data: Block }, gap: number = space.xs) => (
    <Press key={key} onHold={() => actions.copy(copyTextOf({ key, kind: data.kind, hash: '', data } as Row))} layout={{ paddingHorizontal: space.lg, paddingVertical: gap }}>
      <BlockView id={key} block={data} actions={actions} />
    </Press>
  )
  const block = ({ item }: { item: { key: string; data: Block } }) => held(item)
  return {
    user: ({ item }) => framed(<User key={item.key} id={item.key} data={item.data} actions={actions} />, space.sm),
    para: block,
    heading: block,
    list: ({ item }) => held(item, 1),
    quote: block,
    code: block,
    table: block,
    image: block,
    divider: block,
    tools: ({ item }) => framed(<Tools key={item.key} id={item.key} data={item.data} actions={actions} />, 0),
    event: ({ item }) => framed(<Event key={item.key} id={item.key} data={item.data} actions={actions} />),
    ask: ({ item }) => <View layout={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>{actions.renderAsk(item.data)}</View>,
    outbox: ({ item }) => framed(<Outbox key={item.key} id={item.key} data={item.data} actions={actions} />, space.sm),
    end: ({ item }) => framed(<End key={item.key} data={item.data} />),
  }
}
