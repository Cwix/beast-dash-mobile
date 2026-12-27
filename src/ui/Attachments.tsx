import { useEffect, useSyncExternalStore } from 'react'
import { Accessible, Spinner } from 'app-bdchrome'
import { Text, View } from 'nitro-ui-renderer'
import type { Attachment, Attachments, PickedFile } from '../core/attachments'
import type { IconName } from './icons'
import { Appear, Icon, PillButton } from './kit'
import { Press } from './rows/parts'
import { color, radius, space, TOUCH, type, weight } from './rows/tokens'

export interface Pickers {
  pickPhotos(): Promise<PickedFile[]>
  takePhoto(): Promise<PickedFile[]>
  pickFiles(): Promise<PickedFile[]>
}

export function RoundButton({ icon, label, onPress, tint = color.text, fill, selected }: { icon: IconName; label: string; onPress: () => void; tint?: string; fill?: string; selected?: boolean }) {
  return (
    <Accessible label={label} role="button" selected={selected} ripple={color.ripple} style={{ cornerRadius: TOUCH / 2 }}>
      <Press onTap={onPress} layout={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ background: fill, cornerRadius: radius.pill }} layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={18} color={tint} />
        </View>
      </Press>
    </Accessible>
  )
}

type Tray = { media: Pickers | null; error: string | null }

const closed: Tray = { media: null, error: null }

function createTray() {
  let state = closed
  const listeners = new Set<() => void>()
  return {
    state: () => state,
    set(change: Partial<Tray>) {
      state = { ...state, ...change }
      for (const listener of [...listeners]) listener()
    },
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
  }
}

const trays = new WeakMap<Attachments, ReturnType<typeof createTray>>()

function trayOf(attachments: Attachments) {
  const tray = trays.get(attachments) ?? createTray()
  trays.set(attachments, tray)
  return tray
}

export const sizeOf = (bytes: number) =>(bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`)

function Chip({ item, attachments }: { item: Attachment; attachments: Attachments }) {
  const failed = item.state === 'failed'
  const name = <Text {...type.sub} fontWeight={weight('semibold')} color={failed ? color.red : color.text} numberOfLines={1} ellipsizeMode="tail" layout={{ flexShrink: 1, maxWidth: 140 }}>{item.name}</Text>
  return (
    <View layout={{ minHeight: TOUCH, maxWidth: '100%', width: failed ? '100%' : undefined, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.md }}>
      <View style={{ background: color.surface3, borderColor: failed ? color.redEdge : color.line, cornerRadius: radius.card }} layout={{ position: 'absolute', top: space.xs, right: 0, bottom: space.xs, left: 0, borderWidth: 1 }} />
      {item.state === 'uploading' ? (
        <Accessible label="Working" role="image">
          <Spinner color={color.cyan} size={14} lineWidth={2} animating />
        </Accessible>
      ) : (
        <Icon name={failed ? 'alert' : item.mime.startsWith('image/') ? 'photo' : 'file'} size={16} color={failed ? color.red : color.muted} />
      )}
      {failed ? (
        <View layout={{ flex: 1, paddingVertical: space.xs }}>
          {name}
          <Text {...type.caption} color={color.red} numberOfLines={2}>{item.error ?? 'Upload failed'}</Text>
        </View>
      ) : (
        <>
          {name}
          <Text {...type.caption} color={color.dim} numberOfLines={1}>{item.state === 'done' ? sizeOf(item.size) : `${Math.round(item.progress * 100)} %`}</Text>
        </>
      )}
      {item.canRetry && <PillButton title="Try again" kind="secondary" size={36} onPress={() => attachments.retry(item.id)} />}
      <RoundButton icon="x" label={`Remove ${item.name}`} tint={color.muted} onPress={() => attachments.remove(item.id)} />
    </View>
  )
}

export function AttachmentStrip({ attachments }: { attachments: Attachments }) {
  const items = useSyncExternalStore(attachments.subscribe, attachments.list)
  const tray = trayOf(attachments)
  const { media, error } = useSyncExternalStore(tray.subscribe, tray.state)
  if (!items.length && !media && error === null) return null
  const pick = (from: () => Promise<PickedFile[]>) => () => {
    tray.set(closed)
    from().then(attachments.add, (failure: unknown) => tray.set({ error: failure instanceof Error ? failure.message : 'Nothing was attached' }))
  }
  return (
    <View layout={{ paddingHorizontal: space.md, paddingVertical: space.xs }}>
      {media && (
        <Appear>
          <View layout={{ flexDirection: 'row', gap: 6 }}>
            <View layout={{ flex: 1 }}>
              <PillButton title="Photos" kind="secondary" size={44} icon="photo" onPress={pick(() => media.pickPhotos())} />
            </View>
            <View layout={{ flex: 1 }}>
              <PillButton title="Camera" kind="secondary" size={44} icon="camera" onPress={pick(() => media.takePhoto())} />
            </View>
            <View layout={{ flex: 1 }}>
              <PillButton title="Files" kind="secondary" size={44} icon="file" onPress={pick(() => media.pickFiles())} />
            </View>
          </View>
        </Appear>
      )}
      {error !== null && <Text {...type.sub} color={color.red} numberOfLines={2}>{error}</Text>}
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm }}>
        {items.map((item) => <Chip key={item.id} item={item} attachments={attachments} />)}
      </View>
    </View>
  )
}

export function AttachButton({ attachments, media }: { attachments: Attachments; media: Pickers }) {
  const tray = trayOf(attachments)
  const open = useSyncExternalStore(tray.subscribe, tray.state).media !== null
  useEffect(() => () => tray.set(closed), [tray])
  return (
    <View layout={{ alignItems: 'flex-start' }}>
      <RoundButton icon={open ? 'x' : 'clip'} label="Attach" selected={open} fill={color.panel2} onPress={() => tray.set({ media: open ? null : media })} />
    </View>
  )
}
