import { useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { Accessible, Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { useSafeAreaInsets, View } from 'nitro-ui-renderer'
import type { BackgroundWork, EndRow } from '../../core/contract'
import { backgroundText, durationText } from '../../core/rows'
import { ComposerHeight } from '../chatChrome'
import { Icon } from '../kit'
import { Press } from './parts'
import { color, radius, space, type } from './tokens'

function useNow(since: number | null): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since])
  return now
}

function Working({ since }: { since: number | null }) {
  const now = useNow(since)
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 10 }}>
      <Spinner color={color.cyan} size={14} lineWidth={2} animating />
      <RichText
        runs={[{ text: since ? `working · ${durationText(Math.max(0, now - since))}` : 'working…', code: true, bold: true }]}
        size={type.mono.fontSize}
        lineHeight={type.mono.lineHeight}
        color={color.cyan}
        selectable={false}
      />
    </View>
  )
}

function Background({ work }: { work: BackgroundWork }) {
  const now = useNow(work.since)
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
              <RichText runs={[{ text: words }]} size={type.sub.fontSize} lineHeight={type.sub.lineHeight} color={color.text} selectable={false} />
            </View>
            {work.since !== null && (
              <RichText
                runs={[{ text: durationText(Math.max(0, now - work.since)), code: true }]}
                size={type.mono.fontSize}
                lineHeight={type.mono.lineHeight}
                color={color.dim}
                selectable={false}
              />
            )}
            {expands && <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} color={color.dim} />}
          </View>
          {open && work.items.map((item, i) => (
            <RichText key={i} runs={[{ text: item }]} size={type.sub.fontSize} lineHeight={type.sub.lineHeight} color={color.muted} selectable={false} />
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
