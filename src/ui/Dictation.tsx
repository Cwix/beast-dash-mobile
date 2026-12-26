import { useEffect, useState, useSyncExternalStore } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import type { Dictation } from '../core/dictation'
import { Tap } from './Attachments'

const BARS = 32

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
    <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text color="#f2f3f5" fontSize={13} numberOfLines={1}>{clock(Date.now() - since)}</Text>
      <View layout={{ flex: 1, height: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 }}>
        {levels.map((level, index) => (
          <View key={index} style={{ background: '#4f9dff', cornerRadius: 1 }} layout={{ width: 3, height: Math.max(2, level * 28) }} />
        ))}
      </View>
    </View>
  )
}

function Line({ text, color = '#bdc0c7' }: { text: string; color?: string }) {
  return (
    <View layout={{ flex: 1 }}>
      <Text color={color} fontSize={13} numberOfLines={2}>{text}</Text>
    </View>
  )
}

export function MicButton({ dictation }: { dictation: Dictation }) {
  const { phase } = useDictation(dictation)
  const listening = phase === 'starting' || phase === 'recording'
  return <Tap label={listening ? 'Stop mic' : 'Mic'} color={listening ? '#fa5f5a' : '#f2f3f5'} onPress={() => void (listening ? dictation.stop() : dictation.start())} />
}

export function DictationBar({ dictation }: { dictation: Dictation }) {
  const { phase, lang, startedAt, note, error, canRetry, serbian } = useDictation(dictation)
  useEffect(() => () => void dictation.interrupt(), [dictation])
  if (phase === 'idle' && error === null && serbian === null) return null
  const listening = phase === 'starting' || phase === 'recording'
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
      {phase === 'starting' && <Line text={note ? `Starting mic… ${note}` : 'Starting mic…'} />}
      {phase === 'recording' && startedAt !== null && <Meter dictation={dictation} since={startedAt} />}
      {phase === 'recording' && note !== null && <Line text={note} />}
      {phase === 'transcribing' && <Line text="Writing it down…" />}
      {phase === 'kept' && <Line text={error ?? 'Recording kept'} color="#f5b342" />}
      {phase === 'idle' && <Line text={error ?? 'Sounded Serbian'} />}
      {listening && <Tap label={lang.toUpperCase()} onPress={() => dictation.setLang(lang === 'sr' ? 'en' : 'sr')} />}
      {listening && <Tap label="Stop mic" color="#fa5f5a" onPress={() => void dictation.stop()} />}
      {phase === 'kept' && canRetry && <Tap label="Try again" color="#4f9dff" onPress={() => void dictation.retry()} />}
      {phase === 'kept' && <Tap label="Discard" onPress={dictation.discard} />}
      {phase === 'idle' && serbian !== null && <Tap label="Redo" color="#4f9dff" onPress={() => void dictation.redoAsSerbian()} />}
      {phase === 'idle' && serbian !== null && <Tap label="✕" onPress={dictation.dismissRedo} />}
    </View>
  )
}
