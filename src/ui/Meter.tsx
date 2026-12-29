import { Accessible } from 'app-bdchrome'
import { Text, View } from 'nitro-ui-renderer'
import { color, radius, space, type } from './theme'

const COLUMNS = 45
const COLUMN_MS = 4 * 2000
const FAINT = 0.3

export const levelTint = (value: number, warn: number, hot: number): string => (value > hot ? color.red : value > warn ? color.amber : color.cyan)

const within = (pct: number) => Math.min(100, Math.max(0, pct))

const RING = 14
const DOT = 2.5
const DOTS = 24

export function Ring({ pct, mark, tint }: { pct: number; mark: number | null; tint: string }) {
  const filled = Math.ceil((within(pct) / 100) * DOTS)
  const marked = mark === null ? null : Math.round((within(mark) / 100) * DOTS) % DOTS
  return (
    <View isUserInteractionEnabled={false} layout={{ width: RING, height: RING }}>
      {Array.from({ length: DOTS }, (_, i) => {
        const turn = (i / DOTS) * 2 * Math.PI
        return (
          <View
            key={i}
            style={{ background: i === marked ? color.text : i < filled ? tint : color.line2, cornerRadius: radius.pill }}
            layout={{ position: 'absolute', width: DOT, height: DOT, left: ((RING - DOT) / 2) * (1 + Math.sin(turn)), top: ((RING - DOT) / 2) * (1 - Math.cos(turn)) }}
          />
        )
      })}
    </View>
  )
}

export function Bar({ pct, tint }: { pct: number; tint: string }) {
  return (
    <View style={{ background: color.panel2, cornerRadius: radius.pill }} layout={{ height: 4, overflow: 'hidden' }}>
      <View style={{ background: tint, cornerRadius: radius.pill }} layout={{ height: 4, width: `${within(pct)}%` }} />
    </View>
  )
}

export function columns(times: number[], values: number[]): number[] {
  const peaks = new Map<number, number>()
  values.forEach((value, i) => {
    const column = Math.floor(times[i]! / COLUMN_MS)
    peaks.set(column, Math.max(peaks.get(column) ?? 0, value))
  })
  return [...peaks.values()].slice(-COLUMNS)
}

export function Columns({ times, values, tint, height }: { times: number[]; values: number[]; tint: string; height: number }) {
  const peaks = columns(times, values)
  const slots = [...Array<null>(COLUMNS - peaks.length).fill(null), ...peaks]
  return (
    <View isUserInteractionEnabled={false} layout={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 1 }}>
      {slots.map((peak, i) => (
        <View
          key={i}
          style={{ background: peak === null ? undefined : tint, opacity: i === COLUMNS - 1 ? 1 : FAINT }}
          layout={{ flex: 1, height: peak === null ? 0 : Math.max(2, (within(peak) / 100) * height) }}
        />
      ))}
    </View>
  )
}

export function Meter({ label, value, pct, tint, note }: { label: string; value: string; pct: number | null; tint: string; note?: string }) {
  return (
    <Accessible label={[label, value, note].filter(Boolean).join(', ')} role="text">
      <View layout={{ gap: 6 }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Text {...type.sub} color={color.muted} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{label}</Text>
          <Text {...type.sub} color={color.text} numberOfLines={1} iosRenderer="core-text">{value}</Text>
        </View>
        {pct !== null && <Bar pct={pct} tint={tint} />}
        {note ? <Text {...type.caption} fontWeight="regular" color={color.dim}>{note}</Text> : null}
      </View>
    </Accessible>
  )
}
