import { useContext, useState, useSyncExternalStore } from 'react'
import { Accessible, Shimmer, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import type { BackgroundWork, EndRow } from '../../core/contract'
import { backgroundText, durationText } from '../../core/rows'
import { ChatLive, ComposerHeight } from '../chatChrome'
import { Icon, useNow } from '../kit'
import { Press } from './parts'
import { color, radius, space, type } from './tokens'

function Working({ since }: { since: number | null }) {
  const now = useNow(1000, true, since)
  const { codex, connected } = useContext(ChatLive)
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 10 }}>
      <Shimmer active={connected} pulse>
        <Icon name={codex ? 'openai' : 'claude'} size={16} color={codex ? color.text : color.claude} />
      </Shimmer>
      <Text {...type.callout} color={color.muted}>{since ? `Working for ${durationText(Math.max(0, now - since))}` : 'Working…'}</Text>
    </View>
  )
}

function Background({ work }: { work: BackgroundWork }) {
  const now = useNow(1000, true, work.since)
  const [open, setOpen] = useState(false)
  const words = backgroundText(work)
  const expands = work.items.length > 0
  return (
    <View layout={{ flexDirection: 'row', paddingVertical: space.sm }}>
      <Accessible label={words} role={expands ? 'button' : 'text'} ripple={color.ripple} style={{ cornerRadius: radius.card }}>
        <Press
          onTap={expands ? () => setOpen(!open) : undefined}
          style={{ background: color.surface2, cornerRadius: radius.card }}
          layout={{ minHeight: 44, justifyContent: 'center', gap: space.xs, paddingHorizontal: 14, paddingVertical: space.sm }}
        >
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Spinner color={color.muted} size={14} lineWidth={2} animating />
            <View layout={{ flexShrink: 1 }}>
              <RichText runs={[{ text: words }]} size={type.sub.fontSize} lineHeight={type.sub.lineHeight} color={color.text} />
            </View>
            {work.since !== null && (
              <RichText
                runs={[{ text: durationText(Math.max(0, now - work.since)), code: true }]}
                size={type.mono.fontSize}
                lineHeight={type.mono.lineHeight}
                color={color.dim}
              />
            )}
            {expands && <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} color={color.dim} />}
          </View>
          {open && work.items.map((item, i) => (
            <RichText key={i} runs={[{ text: item }]} size={type.sub.fontSize} lineHeight={type.sub.lineHeight} color={color.muted} />
          ))}
        </Press>
      </Accessible>
    </View>
  )
}

export function End({ data }: { data: EndRow }) {
  const safe = useSafeAreaInsets()
  const height = useContext(ComposerHeight)
  const composer = useSyncExternalStore(height.subscribe, height.get)
  return (
    <View>
      {data.working && <Working since={data.since} />}
      {data.background && <Background work={data.background} />}
      <View layout={{ height: composer + space.lg + safe.bottom }} />
    </View>
  )
}
