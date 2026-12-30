import { useCallback, useContext, useEffect, useSyncExternalStore } from 'react'
import { Accessible, BDChrome, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { Image, Text, useViewSize, View, type ViewRef } from 'nitro-ui-renderer'
import { ImageLoader } from 'nitro-ui-renderer/hybrids'
import type { Block, CodeBlock, ImageBlock, Run, TableBlock } from '../../core/contract'
import { textsOf } from '../../core/find'
import { isWebLink, tilesIn } from '../../core/markdown'
import { captionOf, isVideo, MissingPicture, pictureGrid, pictureSize, pictureTile, type PictureSize } from '../../core/pictures'
import type { IconName } from '../icons'
import { Icon } from '../kit'
import type { RowActions } from './actions'
import { useCurrentHit, useMarks } from './found'
import { textRun } from './linkIcons'
import { FilesContext, Mono, Panel, Press, Rich, Sideways, useLink } from './parts'
import { Show } from './Show'
import { color, MONO_ADVANCE, radius, space, textScale, TOUCH, type } from './tokens'
import { useOpen } from './useOpen'

const CODE_LINES = 40
const TABLE_ROWS = 60
const INDENT = 16
const MARKER = 22
const CELL_MIN = 56
const BOLD = 1.15
const ICON = 1.75
const CELL_MAX = 260
const PICTURES = 32
const PHONE = 360
const CAPTION_ROOM = 220
const SMALL = 120
const PLAY = 56

const indent = (depth = 0) => ({ marginLeft: depth * INDENT })

type BlockActions = Pick<RowActions, 'copy' | 'loadImage' | 'pictures'>

export function copy(actions: Pick<RowActions, 'copy'>, text: string) {
  BDChrome.haptic('light')
  actions.copy(text)
}

export function Machine({ text, suffix = '', font = type.monoSm, tint = color.dim, part }: { text: string; suffix?: string; font?: { fontSize: number; lineHeight: number }; tint?: string; part?: number }) {
  const marked = useMarks([{ text, code: true }], part).map(textRun)
  const runs = suffix ? [...marked, { text: suffix, code: true }] : marked
  return <RichText runs={runs} size={font.fontSize} lineHeight={font.lineHeight} color={tint} isUserInteractionEnabled={false} />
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

const widthOf = (runs: Run[]) => runs.reduce((n, r) => n + r.text.length * (r.code ? type.monoIn.fontSize * MONO_ADVANCE : type.sub.fontSize * 0.55) + (r.icon ? type.sub.fontSize * ICON : 0), 0) * textScale()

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
  const text = () => rows.map(r => r.map(c => c.map(x => x.raw ?? x.text).join('')).join('\t')).join('\n')
  return (
    <Panel corner={radius.field}>
      <Head lang="" title="Copy table" onTap={() => copy(actions, text())} />
      <Sideways width={widths.reduce((n, w) => n + w, 0)}>
        {(cut ? rows.slice(0, TABLE_ROWS + 1) : rows).map((cells, y) => (
          <View key={y} layout={{ flexDirection: 'row' }}>
            {widths.map((width, x) => (
              <View key={x} layout={{ width, flexGrow: x === widths.length - 1 ? 1 : 0, paddingHorizontal: space.sm, paddingVertical: space.xs, borderWidth: 0.5 }} style={{ borderColor: color.line }}>
                <Rich runs={(cells[x] ?? []).map(r => ({ ...r, bold: r.bold || y === 0 }))} fontSize={type.sub.fontSize} part={part === undefined ? undefined : part + y * widths.length + x} />
              </View>
            ))}
          </View>
        ))}
      </Sideways>
      {cut ? <RowButton title={`Show ${block.rows.length - TABLE_ROWS} more rows`} onTap={toggle} /> : null}
    </Panel>
  )
}

type PictureLoad = { loader: ImageLoader; state: 'loading' | 'loaded' | 'failed' | 'missing'; turn: number }

type Seen = { state: PictureLoad['state']; turn: number; size?: PictureSize; seconds?: number }

const pictures = new WeakMap<RowActions['loadImage'], Map<string, PictureLoad>>()
const sizes = new Map<string, PictureSize>()
const tiles = new Map<string, ViewRef>()
const turns = new Map<string, number>()
const rooms = new Map<string, number>()
const watchers = new Set<() => void>()

const notify = () => {
  for (const watcher of [...watchers]) watcher()
}

const watch = (watcher: () => void) => {
  watchers.add(watcher)
  return () => {
    watchers.delete(watcher)
  }
}

function pictureOf(src: string, load: RowActions['loadImage'], turn: number): PictureLoad {
  const known = pictures.get(load) ?? new Map<string, PictureLoad>()
  pictures.set(load, known)
  const cached = known.get(src)
  if (cached?.turn === turn) return cached
  const settle = (state: PictureLoad['state']) => {
    picture.state = state
    notify()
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
  const picture: PictureLoad = { loader, state: 'loading', turn }
  known.set(src, picture)
  if (known.size > PICTURES) known.delete(known.keys().next().value!)
  return picture
}

const cover = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: space.xs } as const

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

const clock = (seconds: number) => {
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function PlayMark({ seconds, room }: { seconds: number | undefined; room: number }) {
  const mark = Math.min(PLAY, Math.round(room / 2))
  return (
    <View isUserInteractionEnabled={false} layout={cover}>
      <View style={{ background: 'rgba(14,14,15,0.62)', borderColor: color.line2, cornerRadius: radius.pill }} layout={{ width: mark, height: mark, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="play" size={Math.round(mark * 0.43)} color={color.text} />
      </View>
      {seconds ? (
        <View style={{ background: 'rgba(14,14,15,0.72)', cornerRadius: radius.pill }} layout={{ position: 'absolute', right: space.sm, bottom: space.sm, paddingHorizontal: space.sm, paddingVertical: 2 }}>
          <Text {...type.caption} color={color.text} numberOfLines={1} iosRenderer="core-text">{clock(seconds)}</Text>
        </View>
      ) : null}
    </View>
  )
}

type Box = { width: number; height: number }

function Tile({ block, load, seen, box, place, more, onShow }: {
  block: ImageBlock
  load: RowActions['loadImage']
  seen: Seen
  box: Box
  place: (Box & { left: number; top: number }) | null
  more: number
  onShow: () => void
}) {
  const { src } = block
  const { state, turn, seconds } = seen
  const files = useContext(FilesContext)
  const linkOf = useLink()
  const video = isVideo(src)
  const { loader } = pictureOf(src, load, turn)
  const mount = useCallback((view: ViewRef | null) => {
    if (!view) return
    tiles.set(src, view)
    return () => {
      if (tiles.get(src) === view) tiles.delete(src)
    }
  }, [src])
  const name = block.alt || nameOf(src)
  const label = `${video ? `Play ${name}` : name}${more ? `, and ${more} more` : ''}`
  const failed = state === 'failed' && !video
  const small = box.height < SMALL
  const retry = () => {
    turns.set(src, turn + 1)
    notify()
  }
  const open = block.link && isWebLink(block.link) ? linkOf(block.link) : video ? () => files.play(src) : onShow
  const hold = () => {
    BDChrome.haptic('light')
    files.menu(src, true)
  }
  return (
    <Press onTap={failed ? (small ? retry : undefined) : open} onHold={hold} layout={box}>
      <View ref={mount} style={{ background: state === 'loaded' ? undefined : color.surface, cornerRadius: radius.lg }} layout={{ flex: 1, overflow: 'hidden' }}>
        <Accessible label={failed ? `Couldn't load ${name}, try again` : label} role="button" hidden={failed && !small} layout={place ? { position: 'absolute', ...place } : { flex: 1 }}>
          <Image image={loader} recyclingKey={src} resizeMode="cover" style={{ cornerRadius: radius.lg }} layout={{ flex: 1 }} />
        </Accessible>
        {video ? <PlayMark seconds={seconds} room={box.height} /> : null}
        {state === 'loading' && !video ? (
          <View isUserInteractionEnabled={false} layout={cover}>
            <Accessible label="Loading" role="image">
              <Spinner color={color.dim} size={20} lineWidth={2} animating />
            </Accessible>
          </View>
        ) : null}
        {failed ? (
          <View isUserInteractionEnabled={!small} layout={cover}>
            <Icon name="alert" size={20} color={color.red} />
            {small ? null : <Text {...type.sub} color={color.muted}>Couldn't load the image</Text>}
            {small ? <Text {...type.caption} color={color.muted} numberOfLines={1} iosRenderer="core-text">Try again</Text> : <RowButton title="Try again" onTap={retry} />}
          </View>
        ) : null}
        {more ? (
          <View isUserInteractionEnabled={false} style={{ background: 'rgba(14,14,15,0.62)' }} layout={cover}>
            <Text {...type.headline} color={color.text} numberOfLines={1} iosRenderer="core-text">{`+${more}`}</Text>
          </View>
        ) : null}
        <View isUserInteractionEnabled={false} style={{ borderColor: color.line, cornerRadius: radius.lg }} layout={{ ...cover, borderWidth: 1 }} />
      </View>
    </Press>
  )
}

function Pictures({ block, actions }: { block: ImageBlock; actions: BlockActions }) {
  const files = useContext(FilesContext)
  const { ref, size } = useViewSize()
  const items = tilesIn(block)
  const loadOf = (src: string) => (isVideo(src) ? files.poster : actions.loadImage)
  const snapshot = useSyncExternalStore(watch, () => JSON.stringify(items.map(({ src }): Seen => {
    const turn = turns.get(src) ?? 0
    const picture = pictures.get(loadOf(src))?.get(src)
    return { turn, state: picture?.turn === turn ? picture.state : 'loading', size: sizes.get(src), seconds: files.seconds(src) }
  })))
  const room = Math.round(size?.width || rooms.get(block.src) || PHONE)
  useEffect(() => {
    if (size?.width) rooms.set(block.src, size.width)
  }, [block.src, size?.width])
  const all = (JSON.parse(snapshot) as Seen[]).map((seen, i) => ({ item: items[i]!, seen }))
  const present = all.filter(({ seen }) => seen.state !== 'missing')
  const show = (src: string) => () => {
    const known = pictures.get(actions.loadImage)
    const group = items.filter((item) => !isVideo(item.src)).map((item) => ({ path: item.src, caption: captionOf(item) }))
    const chat = actions.pictures?.() ?? []
    const shown = (chat.some(({ path }) => path === src) ? chat : group).filter(({ path }) => known?.get(path)?.state !== 'missing')
    files.show(shown.map((picture) => ({ ...picture, view: tiles.get(picture.path) })), shown.findIndex(({ path }) => path === src))
  }
  const single = () => {
    const { item, seen } = present[0]!
    const { width, height, picture } = pictureTile(seen.size, room)
    const place = picture && { ...picture, left: (width - picture.width) / 2, top: Math.max(0, (height - picture.height) / 2) }
    const caption = captionOf(item)
    return (
      <View layout={{ width: Math.max(width, caption ? Math.min(room, CAPTION_ROOM) : 0), gap: 6 }}>
        <Tile block={item} load={loadOf(item.src)} seen={seen} box={{ width, height }} place={place} more={0} onShow={show(item.src)} />
        {caption ? <Text {...type.sub} color={color.dim} numberOfLines={1} iosRenderer="core-text" ellipsizeMode="tail">{caption}</Text> : null}
      </View>
    )
  }
  const grid = () => {
    const { columns, gap, width, height, wideFirst, shown, more } = pictureGrid(present.length, room)
    const across = columns * width + gap * (columns - 1)
    return (
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap, width: across }}>
        {present.slice(0, shown).map(({ item, seen }, i) => {
          const box = { width: wideFirst && i === 0 ? across : width, height }
          const scale = seen.size ? Math.max(box.width / seen.size.width, box.height / seen.size.height) : 0
          const filled = seen.size ? { width: Math.ceil(seen.size.width * scale), height: Math.ceil(seen.size.height * scale) } : null
          const place = filled && { ...filled, left: (box.width - filled.width) / 2, top: 0 }
          return <Tile key={i} block={item} load={loadOf(item.src)} seen={seen} box={box} place={place} more={i === shown - 1 ? more : 0} onShow={show(item.src)} />
        })}
      </View>
    )
  }
  return (
    <View ref={ref} layout={{ width: '100%', alignItems: 'flex-start', gap: 6 }}>
      {present.length === 1 ? single() : present.length > 1 ? grid() : null}
      {all.filter(({ seen }) => seen.state === 'missing').map(({ item }, i) => (
        <Press key={i} onHold={() => copy(actions, item.src)}>
          <Text {...type.sub} color={color.dim}>{item.src}</Text>
        </Press>
      ))}
    </View>
  )
}

export const partAfter = (part: number | undefined, before: Block[]) => (part === undefined ? undefined : part + before.flatMap(b => textsOf(b)).length)

export function BlockView({ id, block, actions, tint, fontSize, part, whole }: { id: string; block: Block; actions: BlockActions; tint?: string; fontSize?: number; part?: number; whole?: boolean }) {
  if (block.kind === 'para') {
    return (
      <View layout={indent(block.depth)}>
        <Rich runs={block.runs} tint={tint} fontSize={fontSize} part={part} />
      </View>
    )
  }
  if (block.kind === 'heading') {
    return <Rich runs={block.runs.map(r => ({ ...r, bold: true }))} fontSize={block.level <= 2 ? type.headline.fontSize : type.rowTitle.fontSize} tint={tint} part={part} />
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
                <Text {...type.body} color={color.dim} numberOfLines={1} iosRenderer="core-text">{item.checked ? '☑' : '☐'}</Text>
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
          {block.blocks.map((inner, i) => <BlockView key={i} id={`${id}:${i}`} block={inner} actions={actions} whole={whole} tint={color.muted} fontSize={fontSize} part={partAfter(part, block.blocks.slice(0, i))} />)}
        </View>
      </View>
    )
  }
  if (block.kind === 'code') return <Code id={id} block={block} actions={actions} part={part} whole={whole} />
  if (block.kind === 'table') return <Table id={id} block={block} actions={actions} part={part} whole={whole} />
  if (block.kind === 'image') return <Pictures block={block} actions={actions} />
  if (block.kind === 'show') return <Show block={block} />
  return <View layout={{ height: 1, marginVertical: space.md }} style={{ background: color.line }} />
}
