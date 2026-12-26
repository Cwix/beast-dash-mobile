import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { TapGestureRecognizer, Text, View } from 'nitro-ui-renderer'
import type { Attachment, Attachments, PickedFile } from '../core/attachments'

export interface Pickers {
  pickPhotos(): Promise<PickedFile[]>
  takePhoto(): Promise<PickedFile[]>
  pickFiles(): Promise<PickedFile[]>
}

export function Tap({ label, onPress, color = '#f2f3f5' }: { label: string; onPress: () => void; color?: string }) {
  const gesture = useMemo(() => new TapGestureRecognizer(), [])
  const gestures = useMemo(() => [gesture], [gesture])
  useLayoutEffect(() => {
    gesture.onTap = onPress
  }, [gesture, onPress])
  return (
    <View
      style={{ background: 'rgba(255, 255, 255, 0.09)', cornerRadius: 10 }}
      layout={{ minWidth: 44, minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center' }}
      gestureRecognizers={gestures}
    >
      <Text color={color} fontSize={14} numberOfLines={1}>{label}</Text>
    </View>
  )
}

const statusOf = (item: Attachment) =>
  item.state === 'failed' ? item.error ?? 'Upload failed' : item.state === 'done' ? 'Ready' : `${Math.round(item.progress * 100)} %`

export function AttachmentStrip({ attachments }: { attachments: Attachments }) {
  const items = useSyncExternalStore(attachments.subscribe, attachments.list)
  if (!items.length) return null
  return (
    <View layout={{ gap: 6, paddingHorizontal: 12, paddingVertical: 6 }}>
      {items.map((item) => (
        <View key={item.id} layout={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View layout={{ flex: 1 }}>
            <Text color="#f2f3f5" fontSize={14} numberOfLines={1} ellipsizeMode="tail">{item.name}</Text>
            <Text color={item.state === 'failed' ? '#fa5f5a' : '#979ba4'} fontSize={12} numberOfLines={1}>{statusOf(item)}</Text>
          </View>
          {item.canRetry && <Tap label="Try again" color="#4f9dff" onPress={() => attachments.retry(item.id)} />}
          <Tap label="✕" onPress={() => attachments.remove(item.id)} />
        </View>
      ))}
    </View>
  )
}

export function AttachButton({ attachments, media }: { attachments: Attachments; media: Pickers }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pick = (from: () => Promise<PickedFile[]>) => () => {
    setOpen(false)
    setError(null)
    from().then(attachments.add, (failure: unknown) => setError(failure instanceof Error ? failure.message : 'Nothing was attached'))
  }
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
      <Tap label={open ? '✕' : '+'} onPress={() => setOpen(!open)} />
      {open && <Tap label="Photos" onPress={pick(() => media.pickPhotos())} />}
      {open && <Tap label="Camera" onPress={pick(() => media.takePhoto())} />}
      {open && <Tap label="Files" onPress={pick(() => media.pickFiles())} />}
      {error !== null && <Text color="#fa5f5a" fontSize={12} numberOfLines={2}>{error}</Text>}
    </View>
  )
}
