import { useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { Spinner } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { useSafeAreaInsets, View } from 'nitro-ui-renderer'
import type { EndRow } from '../../core/contract'
import { durationText } from '../../core/rows'
import { ComposerHeight } from '../chatChrome'
import { color, space, type } from './tokens'

function Working({ since }: { since: number | null }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since])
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

export function End({ data }: { data: EndRow }) {
  const safe = useSafeAreaInsets()
  const height = useContext(ComposerHeight)
  const composer = useSyncExternalStore(height.subscribe, height.get)
  return (
    <View>
      {data.working && <Working since={data.since} />}
      <View layout={{ height: composer + space.lg + safe.bottom }} />
    </View>
  )
}
