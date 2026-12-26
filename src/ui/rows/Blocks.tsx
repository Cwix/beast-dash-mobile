import { Image, View } from 'nitro-ui-renderer'
import { ImageLoader } from 'nitro-ui-renderer/hybrids'
import type { Block, CodeBlock, ImageBlock, Run, TableBlock } from '../../core/contract'
import { openLink, type RowActions } from './actions'
import { Button, Label, Mono, Panel, Press, Rich, Sideways } from './parts'
import { color, radius, size, space } from './tokens'
import { useOpen } from './useOpen'

const CODE_LINES = 200
const TABLE_ROWS = 60
const INDENT = 16
const CELL_MIN = 56
const CELL_MAX = 260
const PICTURE_HEIGHT = 200
const PICTURES = 32

const indent = (depth = 0) => ({ marginLeft: depth * INDENT })

function Code({ id, block, actions }: { id: string; block: CodeBlock; actions: RowActions }) {
  const [all, toggle] = useOpen(id)
  const lines = block.text.split('\n')
  const cut = !all && lines.length > CODE_LINES
  return (
    <View layout={indent(block.depth)}>
      <Panel>
        <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: space.md }}>
          <Label fontSize={size.xs}>{block.lang ?? ''}</Label>
          <Button title="Copy" onTap={() => actions.copy(block.text)} />
        </View>
        <Mono text={cut ? lines.slice(0, CODE_LINES).join('\n') : block.text} />
        {cut ? <Button title={`Show ${lines.length - CODE_LINES} more lines`} onTap={toggle} /> : null}
      </Panel>
    </View>
  )
}

const length = (runs: Run[]) => runs.reduce((n, r) => n + r.text.length, 0)

function Table({ id, block, actions }: { id: string; block: TableBlock; actions: RowActions }) {
  const [all, toggle] = useOpen(id)
  const rows = [block.head, ...block.rows]
  const widths = block.head.map((_, i) => {
    const chars = rows.reduce((n, r) => Math.max(n, length(r[i] ?? [])), 1)
    return Math.min(CELL_MAX, Math.max(CELL_MIN, Math.ceil(chars * size.md * 0.55) + space.sm * 2))
  })
  const cut = !all && block.rows.length > TABLE_ROWS
  const text = () => rows.map(r => r.map(c => c.map(x => x.text).join('')).join('\t')).join('\n')
  return (
    <View>
      <Sideways width={widths.reduce((n, w) => n + w, 0)}>
        {(cut ? rows.slice(0, TABLE_ROWS + 1) : rows).map((cells, y) => (
          <View key={y} layout={{ flexDirection: 'row' }} style={{ background: y === 0 ? color.fill : undefined }}>
            {widths.map((width, x) => (
              <View key={x} layout={{ width, paddingHorizontal: space.sm, paddingVertical: space.xs, borderWidth: 0.5 }} style={{ borderColor: color.line2 }}>
                <Rich runs={(cells[x] ?? []).map(r => ({ ...r, bold: r.bold || y === 0 }))} />
              </View>
            ))}
          </View>
        ))}
      </Sideways>
      <View layout={{ flexDirection: 'row' }}>
        <Button title="Copy table" onTap={() => actions.copy(text())} />
        {cut ? <Button title={`Show ${block.rows.length - TABLE_ROWS} more rows`} onTap={toggle} /> : null}
      </View>
    </View>
  )
}

const pictures = new WeakMap<RowActions['loadImage'], Map<string, ImageLoader>>()

function loaderFor(src: string, load: RowActions['loadImage']): ImageLoader {
  const known = pictures.get(load) ?? new Map<string, ImageLoader>()
  pictures.set(load, known)
  const loader = known.get(src) ?? new ImageLoader(() => load(src))
  known.set(src, loader)
  if (known.size > PICTURES) known.delete(known.keys().next().value!)
  return loader
}

function Picture({ block, actions }: { block: ImageBlock; actions: RowActions }) {
  const link = block.link
  return (
    <Press onTap={link ? () => openLink(link) : undefined} onHold={() => actions.copy(block.src)}>
      <Image image={loaderFor(block.src, actions.loadImage)} recyclingKey={block.src} resizeMode="contain" style={{ cornerRadius: radius.md }} layout={{ height: PICTURE_HEIGHT, minWidth: PICTURE_HEIGHT, alignSelf: 'stretch' }} />
      <Label fontSize={size.xs} lines={1}>{block.alt || block.src}</Label>
    </Press>
  )
}

export function BlockView({ id, block, actions, tint }: { id: string; block: Block; actions: RowActions; tint?: string }) {
  if (block.kind === 'para') {
    return (
      <View layout={indent(block.depth)}>
        <Rich runs={block.runs} tint={tint} />
      </View>
    )
  }
  if (block.kind === 'heading') {
    return <Rich runs={block.runs.map(r => ({ ...r, bold: true }))} fontSize={block.level === 1 ? size.xl : block.level === 2 ? size.lg : size.md} tint={tint} />
  }
  if (block.kind === 'list') {
    return (
      <View>
        {block.items.map((item, i) => (
          <View key={i} layout={{ flexDirection: 'row', gap: space.sm, ...indent(item.depth) }}>
            <View layout={{ minWidth: INDENT }}>
              <Label fontSize={size.md} tint={color.muted}>{item.checked === null ? item.marker : item.checked ? '☑' : '☐'}</Label>
            </View>
            <View layout={{ flexShrink: 1 }}>
              <Rich runs={item.runs} tint={tint} />
            </View>
          </View>
        ))}
      </View>
    )
  }
  if (block.kind === 'quote') {
    return (
      <View layout={{ flexDirection: 'row', gap: space.sm, ...indent(block.depth) }}>
        <View layout={{ width: 3 }} style={{ background: color.line2, cornerRadius: 2 }} />
        <View layout={{ flexGrow: 1, flexShrink: 1 }}>
          {block.blocks.map((inner, i) => <BlockView key={i} id={`${id}:${i}`} block={inner} actions={actions} tint={color.muted} />)}
        </View>
      </View>
    )
  }
  if (block.kind === 'code') return <Code id={id} block={block} actions={actions} />
  if (block.kind === 'table') return <Table id={id} block={block} actions={actions} />
  if (block.kind === 'image') return <Picture block={block} actions={actions} />
  return <View layout={{ height: 1, marginVertical: space.sm }} style={{ background: color.line2 }} />
}
