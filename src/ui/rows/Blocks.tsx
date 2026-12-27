import { useEffect, useState } from 'react'
import { Accessible, BDChrome, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { Image, Text, View } from 'nitro-ui-renderer'
import { ImageLoader } from 'nitro-ui-renderer/hybrids'
import type { Block, CodeBlock, ImageBlock, Run, TableBlock } from '../../core/contract'
import { MissingPicture } from '../../core/pictures'
import type { IconName } from '../icons'
import { Icon } from '../kit'
import type { RowActions } from './actions'
import { Mono, Panel, Press, Rich, Sideways, useLink } from './parts'
import { color, MONO_ADVANCE, radius, space, TOUCH, type } from './tokens'
import { useOpen } from './useOpen'

const CODE_LINES = 40
const TABLE_ROWS = 60
const INDENT = 16
const MARKER = 22
const CELL_MIN = 56
const BOLD = 1.15
const CELL_MAX = 260
const PICTURE_HEIGHT = 200
const PICTURES = 32

const indent = (depth = 0) => ({ marginLeft: depth * INDENT })

type BlockActions = Pick<RowActions, 'copy' | 'loadImage'>

export function copy(actions: Pick<RowActions, 'copy'>, text: string) {
  BDChrome.haptic('light')
  actions.copy(text)
}

export function Machine({ text, font = type.monoSm, tint = color.dim }: { text: string; font?: { fontSize: number; lineHeight: number }; tint?: string }) {
  return <RichText runs={[{ text, code: true }]} size={font.fontSize} lineHeight={font.lineHeight} color={tint} selectable={false} isUserInteractionEnabled={false} />
}

export function RowButton({ title, icon, tint = color.muted, onTap }: { title: string; icon?: IconName; tint?: string; onTap: () => void }) {
  return (
    <Accessible label={title} role="button" ripple={color.ripple} style={{ cornerRadius: radius.md }}>
      <Press onTap={onTap} layout={{ minHeight: TOUCH, minWidth: TOUCH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: space.sm }}>
        {icon && <Icon name={icon} size={14} color={tint} />}
        <Text {...type.caption} color={tint}>{title}</Text>
      </Press>
    </Accessible>
  )
}

function Head({ lang, title, onTap }: { lang: string; title: string; onTap: () => void }) {
  return (
    <>
      <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, paddingLeft: space.md, paddingRight: space.xs }}>
        {lang ? <Machine text={lang} /> : <View />}
        <RowButton title={title} icon="copy" onTap={onTap} />
      </View>
      <View style={{ background: color.line }} layout={{ height: 1 }} />
    </>
  )
}

function Code({ id, block, actions }: { id: string; block: CodeBlock; actions: BlockActions }) {
  const [all, toggle] = useOpen(id)
  const lines = block.text.split('\n')
  const cut = !all && lines.length > CODE_LINES
  return (
    <View layout={indent(block.depth)}>
      <Panel corner={radius.field}>
        <Head lang={block.lang ?? ''} title="Copy" onTap={() => copy(actions, block.text)} />
        <Mono text={cut ? lines.slice(0, CODE_LINES).join('\n') : block.text} />
        {cut ? <RowButton title={`Show ${lines.length - CODE_LINES} more lines`} onTap={toggle} /> : null}
      </Panel>
    </View>
  )
}

const widthOf = (runs: Run[]) => runs.reduce((n, r) => n + r.text.length * (r.code ? type.monoIn.fontSize * MONO_ADVANCE : type.sub.fontSize * 0.55), 0)

function Table({ id, block, actions }: { id: string; block: TableBlock; actions: BlockActions }) {
  const [all, toggle] = useOpen(id)
  const rows = [block.head, ...block.rows]
  const widths = block.head.map((_, i) => {
    const widest = rows.reduce((n, r, y) => Math.max(n, widthOf(r[i] ?? []) * (y === 0 ? BOLD : 1)), 0)
    return Math.min(CELL_MAX, Math.max(CELL_MIN, Math.ceil(widest) + space.sm * 2))
  })
  const cut = !all && block.rows.length > TABLE_ROWS
  const text = () => rows.map(r => r.map(c => c.map(x => x.text).join('')).join('\t')).join('\n')
  return (
    <Panel corner={radius.field}>
      <Head lang="" title="Copy table" onTap={() => copy(actions, text())} />
      <Sideways width={widths.reduce((n, w) => n + w, 0)}>
        {(cut ? rows.slice(0, TABLE_ROWS + 1) : rows).map((cells, y) => (
          <View key={y} layout={{ flexDirection: 'row' }}>
            {widths.map((width, x) => (
              <View key={x} layout={{ width, flexGrow: x === widths.length - 1 ? 1 : 0, paddingHorizontal: space.sm, paddingVertical: space.xs, borderWidth: 0.5 }} style={{ borderColor: color.line }}>
                <Rich runs={(cells[x] ?? []).map(r => ({ ...r, bold: r.bold || y === 0 }))} fontSize={type.sub.fontSize} />
              </View>
            ))}
          </View>
        ))}
      </Sideways>
      {cut ? <RowButton title={`Show ${block.rows.length - TABLE_ROWS} more rows`} onTap={toggle} /> : null}
    </Panel>
  )
}

type PictureLoad = { loader: ImageLoader; state: 'loading' | 'loaded' | 'failed' | 'missing'; watchers: Set<() => void> }

const pictures = new WeakMap<RowActions['loadImage'], Map<string, PictureLoad>>()

function pictureOf(src: string, load: RowActions['loadImage']): PictureLoad {
  const known = pictures.get(load) ?? new Map<string, PictureLoad>()
  pictures.set(load, known)
  const cached = known.get(src)
  if (cached) return cached
  const settle = (state: PictureLoad['state']) => {
    picture.state = state
    for (const watch of picture.watchers) watch()
  }
  const loader = new ImageLoader(() => load(src).then(
    bytes => {
      settle('loaded')
      return bytes
    },
    (error: Error) => {
      settle(error instanceof MissingPicture ? 'missing' : 'failed')
      throw error
    },
  ))
  const picture: PictureLoad = { loader, state: 'loading', watchers: new Set() }
  known.set(src, picture)
  if (known.size > PICTURES) known.delete(known.keys().next().value!)
  return picture
}

const cover = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: space.xs } as const

export function usePicture(src: string, load: RowActions['loadImage']) {
  const picture = pictureOf(src, load)
  const [state, setState] = useState(picture.state)
  useEffect(() => {
    const watch = () => setState(picture.state)
    watch()
    picture.watchers.add(watch)
    return () => {
      picture.watchers.delete(watch)
    }
  }, [picture])
  const retry = () => {
    pictures.get(load)?.delete(src)
    setState('loading')
  }
  return { loader: picture.loader, state, retry }
}

export function PictureFrame({ src, label, picture: { loader, state, retry }, role = 'image', fill }: { src: string; label: string; picture: ReturnType<typeof usePicture>; role?: 'button' | 'image'; fill?: boolean }) {
  const failed = state === 'failed'
  return (
    <View style={{ background: state === 'loaded' ? undefined : color.fill, borderColor: color.line, cornerRadius: radius.field }} layout={{ ...(fill ? { flex: 1 } : { height: PICTURE_HEIGHT }), minWidth: PICTURE_HEIGHT, alignSelf: 'stretch', borderWidth: 1, overflow: 'hidden' }}>
      <Accessible label={label} role={role} hidden={failed} layout={{ flex: 1 }}>
        <Image image={loader} recyclingKey={src} resizeMode="contain" style={{ cornerRadius: radius.field }} layout={{ flex: 1 }} />
      </Accessible>
      {state === 'loading' ? (
        <View isUserInteractionEnabled={false} layout={cover}>
          <Accessible label="Loading" role="image">
            <Spinner color={color.dim} size={20} lineWidth={2} animating />
          </Accessible>
        </View>
      ) : null}
      {failed || (fill && state === 'missing') ? (
        <View layout={cover}>
          <Icon name="alert" size={20} color={color.red} />
          <Text {...type.sub} color={color.muted}>Couldn't load the image</Text>
          <RowButton title="Try again" onTap={retry} />
        </View>
      ) : null}
    </View>
  )
}

function Picture({ block, actions }: { block: ImageBlock; actions: BlockActions }) {
  const picture = usePicture(block.src, actions.loadImage)
  const { state } = picture
  const open = useLink()(block.link ?? block.src)
  const caption = <Text {...type.sub} color={color.dim} numberOfLines={1} ellipsizeMode="tail">{block.alt || block.src}</Text>
  if (state === 'missing') return caption
  return (
    <Press onTap={state === 'failed' ? undefined : open} onHold={() => copy(actions, block.src)} layout={{ gap: space.xs }}>
      <PictureFrame src={block.src} label={block.alt || 'Image'} picture={picture} role={open ? 'button' : 'image'} />
      {caption}
    </Press>
  )
}

export function BlockView({ id, block, actions, tint, fontSize }: { id: string; block: Block; actions: BlockActions; tint?: string; fontSize?: number }) {
  if (block.kind === 'para') {
    return (
      <View layout={indent(block.depth)}>
        <Rich runs={block.runs} tint={tint} fontSize={fontSize} />
      </View>
    )
  }
  if (block.kind === 'heading') {
    return <Rich runs={block.runs.map(r => ({ ...r, bold: true }))} fontSize={block.level <= 2 ? type.headline.fontSize : type.rowTitle.fontSize} tint={tint} />
  }
  if (block.kind === 'list') {
    return (
      <View>
        {block.items.map((item, i) => (
          <View key={i} layout={{ flexDirection: 'row', ...indent(item.depth) }}>
            <View layout={{ minWidth: MARKER, paddingRight: space.xs }}>
              {item.checked === null ? (
                <Machine text={item.marker} font={{ fontSize: type.mono.fontSize, lineHeight: type.body.lineHeight }} />
              ) : (
                <Text {...type.body} color={color.dim}>{item.checked ? '☑' : '☐'}</Text>
              )}
            </View>
            <View layout={{ flexShrink: 1 }}>
              <Rich runs={item.runs} tint={tint} fontSize={fontSize} />
            </View>
          </View>
        ))}
      </View>
    )
  }
  if (block.kind === 'quote') {
    return (
      <View layout={{ flexDirection: 'row', gap: space.md, ...indent(block.depth) }}>
        <View layout={{ width: 2 }} style={{ background: color.line2 }} />
        <View layout={{ flexGrow: 1, flexShrink: 1 }}>
          {block.blocks.map((inner, i) => <BlockView key={i} id={`${id}:${i}`} block={inner} actions={actions} tint={color.muted} fontSize={fontSize} />)}
        </View>
      </View>
    )
  }
  if (block.kind === 'code') return <Code id={id} block={block} actions={actions} />
  if (block.kind === 'table') return <Table id={id} block={block} actions={actions} />
  if (block.kind === 'image') return <Picture block={block} actions={actions} />
  return <View layout={{ height: 1, marginVertical: space.md }} style={{ background: color.line }} />
}
