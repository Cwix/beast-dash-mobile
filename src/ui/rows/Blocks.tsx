import { useCallback, useContext, useEffect, useState } from 'react'
import { Accessible, BDChrome, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { Image, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { ImageLoader } from 'nitro-ui-renderer/hybrids'
import type { Block, CodeBlock, ImageBlock, Run, TableBlock } from '../../core/contract'
import { textsOf } from '../../core/find'
import { isWebLink } from '../../core/markdown'
import { isVideo, MissingPicture, pictureSize, type PictureSize } from '../../core/pictures'
import type { IconName } from '../icons'
import { Icon } from '../kit'
import type { RowActions } from './actions'
import { useCurrentHit, useMarks } from './found'
import { FilesContext, Mono, Panel, Press, Rich, Sideways, useLink } from './parts'
import { color, MONO_ADVANCE, radius, space, textScale, TOUCH, type } from './tokens'
import { useOpen } from './useOpen'

const CODE_LINES = 40
const TABLE_ROWS = 60
const INDENT = 16
const MARKER = 22
const CELL_MIN = 56
const BOLD = 1.15
const CELL_MAX = 260
const PICTURE_HEIGHT = 360
const PICTURE_WIDTH = 480
const PICTURE_MIN = 120
const PICTURES = 32

const indent = (depth = 0) => ({ marginLeft: depth * INDENT })

type BlockActions = Pick<RowActions, 'copy' | 'loadImage' | 'pictures'>

export function copy(actions: Pick<RowActions, 'copy'>, text: string) {
  BDChrome.haptic('light')
  actions.copy(text)
}

export function Machine({ text, suffix = '', font = type.monoSm, tint = color.dim, part }: { text: string; suffix?: string; font?: { fontSize: number; lineHeight: number }; tint?: string; part?: number }) {
  const marked = useMarks([{ text, code: true }], part)
  const runs = suffix ? [...marked, { text: suffix, code: true }] : marked
  return <RichText runs={runs} size={font.fontSize} lineHeight={font.lineHeight} color={tint} selectable={false} isUserInteractionEnabled={false} />
}

export function RowButton({ title, icon, tint = color.muted, onTap }: { title: string; icon?: IconName; tint?: string; onTap: () => void }) {
  return (
    <Accessible label={title} role="button" ripple={color.ripple} style={{ cornerRadius: radius.md }}>
      <Press onTap={onTap} layout={{ minHeight: TOUCH, minWidth: TOUCH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: space.sm }}>
        {icon && <Icon name={icon} size={14} color={tint} />}
        <Text {...type.caption} color={tint} numberOfLines={1} iosRenderer="core-text">{title}</Text>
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

function Code({ id, block, actions, part, whole }: { id: string; block: CodeBlock; actions: BlockActions; part?: number; whole?: boolean }) {
  const [all, toggle] = useOpen(id)
  const hit = useCurrentHit()
  const lines = block.text.split('\n')
  const beyond = hit !== null && hit.part === part && block.text.slice(0, hit.at).split('\n').length > CODE_LINES
  const cut = !whole && !all && !beyond && lines.length > CODE_LINES
  return (
    <View layout={indent(block.depth)}>
      <Panel corner={radius.field}>
        <Head lang={block.lang ?? ''} title="Copy" onTap={() => copy(actions, block.text)} />
        <Mono text={cut ? lines.slice(0, CODE_LINES).join('\n') : block.text} part={part} />
        {cut ? <RowButton title={`Show ${lines.length - CODE_LINES} more lines`} onTap={toggle} /> : null}
      </Panel>
    </View>
  )
}

const widthOf = (runs: Run[]) => runs.reduce((n, r) => n + r.text.length * (r.code ? type.monoIn.fontSize * MONO_ADVANCE : type.sub.fontSize * 0.55), 0) * textScale()

function Table({ id, block, actions, part, whole }: { id: string; block: TableBlock; actions: BlockActions; part?: number; whole?: boolean }) {
  const [all, toggle] = useOpen(id)
  const hit = useCurrentHit()
  const rows = [block.head, ...block.rows]
  const widths = block.head.map((_, i) => {
    const widest = rows.reduce((n, r, y) => Math.max(n, widthOf(r[i] ?? []) * (y === 0 ? BOLD : 1)), 0)
    return Math.min(CELL_MAX, Math.max(CELL_MIN, Math.ceil(widest) + space.sm * 2))
  })
  const cell = hit === null || part === undefined ? 0 : hit.part - part
  const beyond = cell >= (TABLE_ROWS + 1) * widths.length
  const cut = !whole && !all && !beyond && block.rows.length > TABLE_ROWS
  const text = () => rows.map(r => r.map(c => c.map(x => x.text).join('')).join('\t')).join('\n')
  return (
    <Panel corner={radius.field}>
      <Head lang="" title="Copy table" onTap={() => copy(actions, text())} />
      <Sideways width={widths.reduce((n, w) => n + w, 0)}>
        {(cut ? rows.slice(0, TABLE_ROWS + 1) : rows).map((cells, y) => (
          <View key={y} layout={{ flexDirection: 'row' }}>
            {widths.map((width, x) => (
              <View key={x} layout={{ width, flexGrow: x === widths.length - 1 ? 1 : 0, paddingHorizontal: space.sm, paddingVertical: space.xs, borderWidth: 0.5 }} style={{ borderColor: color.line }}>
                <Rich runs={(cells[x] ?? []).map(r => ({ ...r, bold: r.bold || y === 0 }))} fontSize={type.sub.fontSize} tint={block.dim ? color.muted : undefined} part={part === undefined ? undefined : part + y * widths.length + x} />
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
const sizes = new Map<string, PictureSize>()
const tiles = new Map<string, ViewRef>()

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
      const size = pictureSize(bytes)
      if (size) sizes.set(src, size)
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

function usePicture(src: string, load: RowActions['loadImage'], length: (src: string) => number | undefined) {
  const picture = pictureOf(src, load)
  const [shown, setShown] = useState(() => ({ state: picture.state, size: sizes.get(src), seconds: length(src) }))
  useEffect(() => {
    const watch = () => setShown({ state: picture.state, size: sizes.get(src), seconds: length(src) })
    watch()
    picture.watchers.add(watch)
    return () => {
      picture.watchers.delete(watch)
    }
  }, [picture, src, length])
  const retry = () => {
    pictures.get(load)?.delete(src)
    setShown({ ...shown, state: 'loading' })
  }
  return { ...shown, loader: picture.loader, retry }
}

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

const clock = (seconds: number) => {
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function tileOf(size: PictureSize | undefined) {
  if (!size) return { width: PICTURE_WIDTH, aspectRatio: 16 / 9 }
  const aspectRatio = Math.min(Math.max(size.width / size.height, 0.45), 4)
  return { width: Math.max(PICTURE_MIN, Math.min(size.width, PICTURE_WIDTH, PICTURE_HEIGHT * aspectRatio)), aspectRatio }
}

function PlayMark({ seconds }: { seconds: number | undefined }) {
  return (
    <View isUserInteractionEnabled={false} layout={cover}>
      <View style={{ background: 'rgba(12,13,18,0.62)', borderColor: color.line2, cornerRadius: radius.pill }} layout={{ width: 56, height: 56, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="play" size={24} color={color.text} />
      </View>
      {seconds ? (
        <View style={{ background: 'rgba(12,13,18,0.72)', cornerRadius: radius.pill }} layout={{ position: 'absolute', right: space.sm, bottom: space.sm, paddingHorizontal: space.sm, paddingVertical: 2 }}>
          <Text {...type.caption} color={color.text} numberOfLines={1} iosRenderer="core-text">{clock(seconds)}</Text>
        </View>
      ) : null}
    </View>
  )
}

function Picture({ block, actions }: { block: ImageBlock; actions: BlockActions }) {
  const { src } = block
  const files = useContext(FilesContext)
  const linkOf = useLink()
  const video = isVideo(src)
  const { loader, state, size, seconds, retry } = usePicture(src, video ? files.poster : actions.loadImage, files.seconds)
  const mount = useCallback((view: ViewRef | null) => {
    if (!view) return
    tiles.set(src, view)
    return () => {
      if (tiles.get(src) === view) tiles.delete(src)
    }
  }, [src])
  const name = nameOf(src)
  const { width, aspectRatio } = tileOf(size)
  if (state === 'missing') return <Text {...type.sub} color={color.dim} numberOfLines={1} iosRenderer="core-text" ellipsizeMode="tail">{block.alt || src}</Text>
  const failed = state === 'failed' && !video
  const show = () => {
    const known = pictures.get(actions.loadImage)
    const paths = (actions.pictures?.() ?? []).filter((path) => known?.get(path)?.state !== 'missing')
    const all = paths.includes(src) ? paths : [src]
    files.show(all.map((path) => ({ path, view: tiles.get(path) })), all.indexOf(src))
  }
  const open = block.link && isWebLink(block.link) ? linkOf(block.link) : video ? () => files.play(src) : show
  return (
    <Press onTap={failed ? undefined : open} onHold={() => copy(actions, src)} layout={{ width, maxWidth: '100%', gap: 6 }}>
      <View ref={mount} style={{ background: state === 'loaded' ? undefined : color.surface, cornerRadius: radius.lg }} layout={{ width: '100%', aspectRatio, overflow: 'hidden' }}>
        <Accessible label={video ? `Play ${block.alt || name}` : block.alt || name} role="button" hidden={failed} layout={{ flex: 1 }}>
          <Image image={loader} recyclingKey={src} resizeMode="cover" style={{ cornerRadius: radius.lg }} layout={{ flex: 1 }} />
        </Accessible>
        {video ? <PlayMark seconds={seconds} /> : null}
        {state === 'loading' && !video ? (
          <View isUserInteractionEnabled={false} layout={cover}>
            <Accessible label="Loading" role="image">
              <Spinner color={color.dim} size={20} lineWidth={2} animating />
            </Accessible>
          </View>
        ) : null}
        {failed ? (
          <View layout={cover}>
            <Icon name="alert" size={20} color={color.red} />
            <Text {...type.sub} color={color.muted}>Couldn't load the image</Text>
            <RowButton title="Try again" onTap={retry} />
          </View>
        ) : null}
        <View isUserInteractionEnabled={false} style={{ borderColor: color.line, cornerRadius: radius.lg }} layout={{ ...cover, borderWidth: 1 }} />
      </View>
      {block.alt && block.alt !== name ? <Text {...type.sub} color={color.dim} numberOfLines={1} iosRenderer="core-text" ellipsizeMode="tail">{block.alt}</Text> : null}
    </Press>
  )
}

export const partAfter = (part: number | undefined, before: Block[]) => (part === undefined ? undefined : part + before.flatMap(textsOf).length)

export function BlockView({ id, block, actions, tint: asked, fontSize: given, part, whole }: { id: string; block: Block; actions: BlockActions; tint?: string; fontSize?: number; part?: number; whole?: boolean }) {
  const dim = 'dim' in block ? block.dim : undefined
  const tint = dim ? color.muted : asked
  const fontSize = dim ? type.callout.fontSize : given
  const body = dim ? type.callout : type.body
  if (block.kind === 'para') {
    return (
      <View layout={indent(block.depth)}>
        <Rich runs={block.runs} tint={tint} fontSize={fontSize} part={part} />
      </View>
    )
  }
  if (block.kind === 'heading') {
    return <Rich runs={block.runs.map(r => ({ ...r, bold: true }))} fontSize={dim ? fontSize : block.level <= 2 ? type.headline.fontSize : type.rowTitle.fontSize} tint={tint} part={part} />
  }
  if (block.kind === 'list') {
    return (
      <View>
        {block.items.map((item, i) => (
          <View key={i} layout={{ flexDirection: 'row', ...indent(item.depth) }}>
            <View layout={{ minWidth: MARKER, paddingRight: space.xs }}>
              {item.checked === null ? (
                <Machine text={item.marker} font={{ fontSize: type.mono.fontSize, lineHeight: body.lineHeight }} />
              ) : (
                <Text {...body} color={color.dim} numberOfLines={1} iosRenderer="core-text">{item.checked ? '☑' : '☐'}</Text>
              )}
            </View>
            <View layout={{ flexShrink: 1 }}>
              <Rich runs={item.runs} tint={tint} fontSize={fontSize} part={part === undefined ? undefined : part + i} />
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
          {block.blocks.map((inner, i) => <BlockView key={i} id={`${id}:${i}`} block={dim && inner.kind !== 'image' && inner.kind !== 'divider' ? { ...inner, dim } : inner} actions={actions} whole={whole} tint={color.muted} fontSize={fontSize} part={partAfter(part, block.blocks.slice(0, i))} />)}
        </View>
      </View>
    )
  }
  if (block.kind === 'code') return <Code id={id} block={block} actions={actions} part={part} whole={whole} />
  if (block.kind === 'table') return <Table id={id} block={block} actions={actions} part={part} whole={whole} />
  if (block.kind === 'image') return <Picture block={block} actions={actions} />
  return <View layout={{ height: 1, marginVertical: space.md }} style={{ background: color.line }} />
}
