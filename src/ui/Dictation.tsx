import { useEffect, useState, useSyncExternalStore } from 'react'
import { Accessible } from 'app-bdchrome'
import { RichText } from 'app-bdtext'
import { Text, View } from 'nitro-ui-renderer'
import type { Dictation, Lang } from '../core/dictation'
import { RoundButton } from './Attachments'
import { Appear, PillButton } from './kit'
import { Press } from './rows/parts'
import { color, radius, space, TOUCH, type, weight } from './rows/tokens'

const BARS = 5
const BAR_HEIGHT = 20

const useDictation = (dictation: Dictation) => useSyncExternalStore(dictation.subscribe, dictation.state)

const clock = (ms: number) => {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function Meter({ dictation, since }: { dictation: Dictation; since: number }) {
  const [levels, setLevels] = useState<number[]>(() => new Array<number>(BARS).fill(0))
  useEffect(() => {
    const timer = setInterval(() => setLevels((before) => [...before.slice(1), dictation.level()]), 80)
    return () => clearInterval(timer)
  }, [dictation])
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <View layout={{ height: BAR_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        {levels.map((level, index) => (
          <View key={index} style={{ background: color.cyan, cornerRadius: 1 }} layout={{ width: 3, height: Math.max(2, level * BAR_HEIGHT) }} />
        ))}
      </View>
      <RichText runs={[{ text: clock(Date.now() - since), code: true }]} size={type.mono.fontSize} lineHeight={type.mono.lineHeight} color={color.text} selectable={false} />
    </View>
  )
}

function Line({ text, tint = color.muted }: { text: string; tint?: string }) {
  return (
    <View layout={{ flex: 1 }}>
      <Text {...type.sub} color={tint} numberOfLines={2}>{text}</Text>
    </View>
  )
}

function LangChip({ lang, on, onPress }: { lang: Lang; on: boolean; onPress: () => void }) {
  const word = lang.toUpperCase()
  return (
    <Accessible label={word} role="button" selected={on} ripple={color.ripple} style={{ cornerRadius: TOUCH / 2 }}>
      <Press onTap={onPress} layout={{ minWidth: TOUCH, height: TOUCH, justifyContent: 'center' }}>
        <View style={{ background: on ? color.accentSoft : undefined, borderColor: on ? color.accentEdge : color.line2, cornerRadius: radius.pill }} layout={{ height: 36, borderWidth: 1, paddingHorizontal: space.md, alignItems: 'center', justifyContent: 'center' }}>
          <Text {...type.sub} fontWeight={weight('semibold')} color={on ? color.text : color.muted} numberOfLines={1} iosRenderer="core-text">{word}</Text>
        </View>
      </Press>
    </Accessible>
  )
}

export function MicButton({ dictation }: { dictation: Dictation }) {
  const { phase } = useDictation(dictation)
  const listening = phase === 'starting' || phase === 'recording'
  return <RoundButton icon="mic" label={listening ? 'Stop mic' : 'Dictate'} tint={listening ? color.red : color.muted} fill={listening ? color.redSoft : undefined} onPress={() => void (listening ? dictation.stop() : dictation.start())} />
}

export function DictationBar({ dictation }: { dictation: Dictation }) {
  const { phase, lang, startedAt, note, error, canRetry, serbian } = useDictation(dictation)
  useEffect(() => () => void dictation.interrupt(), [dictation])
  if (phase === 'idle' && error === null && serbian === null) return null
  const listening = phase === 'starting' || phase === 'recording'
  return (
    <Appear>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.xs }}>
        {phase === 'starting' && <Line text={note ? `Starting mic… ${note}` : 'Starting mic…'} />}
        {phase === 'recording' && startedAt !== null && <Meter dictation={dictation} since={startedAt} />}
        {phase === 'recording' && (note !== null ? <Line text={note} /> : <View layout={{ flex: 1 }} />)}
        {phase === 'transcribing' && <Line text="Writing it down…" />}
        {phase === 'kept' && <Line text={error ?? 'Recording kept'} tint={color.amber} />}
        {phase === 'idle' && <Line text={error ?? 'Sounded Serbian'} />}
        {listening && <LangChip lang="en" on={lang === 'en'} onPress={() => dictation.setLang('en')} />}
        {listening && <LangChip lang="sr" on={lang === 'sr'} onPress={() => dictation.setLang('sr')} />}
        {phase === 'kept' && canRetry && <PillButton title="Try again" kind="primary" size={36} onPress={() => void dictation.retry()} />}
        {phase === 'kept' && <PillButton title="Discard" kind="secondary" size={36} onPress={dictation.discard} />}
        {phase === 'idle' && serbian !== null && <PillButton title="Redo" kind="secondary" size={36} onPress={() => void dictation.redoAsSerbian()} />}
        {phase === 'idle' && serbian !== null && <RoundButton icon="x" label="Close" tint={color.muted} onPress={dictation.dismissRedo} />}
      </View>
    </Appear>
  )
}
