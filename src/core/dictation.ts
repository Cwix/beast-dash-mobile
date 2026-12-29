import { authOf, replyOf, type PickedFile, type Transfer, type UploadReply } from './attachments'
import type { Ports, Server } from './contract'

export const MIN_RECORDING = 2000
const READY_CUE = 500
const HEARD = 0.3
const SILENT_DB = -55
const CONTRAST_DB = 12
const VOICE_DB = -31
const DRIFT_DB = 0.06
const VOICE_SHARE = 0.6
const MIN_MARGIN_DB = 6
const MAX_MARGIN_DB = 18
const SUSTAINED = 7
const SILENCE = 2500
const LISTEN_POLL = 60
const WAKE_LIMIT = 45000
const WAKE_POLL = 400
const HICCUP = 1500
const REDO_OFFER = 12000
const REDO_FAILED = 'Not transcribed — try again'
const REDO_CHANGED = 'The text was already changed, so it was left as it is'
const LANGUAGES: Record<string, string> = {
  bs: 'Bosnian', de: 'German', en: 'English', es: 'Spanish', fr: 'French', hr: 'Croatian', it: 'Italian',
  nl: 'Dutch', pl: 'Polish', pt: 'Portuguese', ru: 'Russian', sl: 'Slovenian', sr: 'Serbian', tr: 'Turkish', uk: 'Ukrainian',
}

const LETTER = '[\\p{L}\\p{M}\\p{N}_]'

function placeOf(draft: string, text: string): number {
  const before = new RegExp(`^${LETTER}`, 'u').test(text) ? `(?<!${LETTER})` : ''
  const after = new RegExp(`${LETTER}$`, 'u').test(text) ? `(?!${LETTER})` : ''
  const words = new RegExp(`${before}${text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}${after}`, 'gu')
  return [...draft.matchAll(words)].at(-1)?.index ?? -1
}

export const languageName = (code: string) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code
  } catch {
    return LANGUAGES[code] ?? code
  }
}

export interface Recorder extends Transfer {
  requestMicrophone(): Promise<boolean>
  startRecording(onInterrupted: () => void): Promise<void>
  stopRecording(): Promise<PickedFile | undefined>
  level(): number
  fileSize(uri: string): number
}

export interface DictationState {
  phase: 'idle' | 'starting' | 'recording' | 'transcribing' | 'kept'
  startedAt: number | null
  note: string | null
  error: string | null
  canRetry: boolean
  redo: string | null
}

export interface Dictation {
  state(): DictationState
  subscribe(fn: () => void): () => void
  onDelivered(fn: () => void): () => void
  level(): number
  start(): Promise<void>
  stop(): Promise<void>
  interrupt(): Promise<void>
  retry(): Promise<void>
  redo(): Promise<void>
  discard(): void
  dispose(): void
}

export interface DictationDeps {
  media: Recorder
  ports: Pick<Ports, 'http' | 'now' | 'after' | 'newId' | 'kv' | 'phase'>
  server(): Server | null
  deliver(text: string): void
  read(): string
  write(text: string): void
}

const AUTO_SEND_KEY = 'dictation-auto-send'

export const autoSends = (kv: Ports['kv']) => kv.get(AUTO_SEND_KEY) === '1'
export const setAutoSend = (kv: Ports['kv'], on: boolean) => kv.set(AUTO_SEND_KEY, on ? '1' : '0')

export const meterLevel = (level: number) => Math.min(1, Math.max(0, Math.sqrt(level) * 2.4 - 0.1))

export const isSpeech = (level: number, elapsed: number) => elapsed > READY_CUE && level > HEARD

const ranked = (levels: number[], rank: number) => [...levels].sort((a, b) => b - a)[rank] ?? SILENT_DB

function createEar() {
  const recent: number[] = []
  let floor = Infinity
  let peak = -Infinity
  let peakAt = 0
  let spokenAt: number | null = null
  return (level: number, now: number) => {
    recent.push(Math.max(SILENT_DB, 20 * Math.log10(level)))
    if (recent.length > SUSTAINED) recent.shift()
    const steady = ranked(recent, SUSTAINED >> 1)
    if (steady >= peak - DRIFT_DB) peakAt = now
    peak = Math.max(steady, peak - DRIFT_DB)
    floor = Math.min(recent.at(-1)!, floor + DRIFT_DB)
    if (spokenAt === null && (peak - floor < CONTRAST_DB || peak < VOICE_DB)) return null
    const margin = Math.min(MAX_MARGIN_DB, Math.max(MIN_MARGIN_DB, (peak - floor) * VOICE_SHARE))
    spokenAt = ranked(recent.slice(-3), 1) > floor + margin ? now : spokenAt ?? peakAt
    return spokenAt
  }
}

interface Flight {
  done: Promise<void>
  drop(): void
}

const inFlight = new WeakMap<Recorder, Map<string, Flight>>()

export function createDictation(session: string, deps: DictationDeps): Dictation {
  const { media, ports } = deps
  const recordingKey = `dictation.${session}`
  const offerKey = `dictation.redo.${session}`
  const listeners = new Set<() => void>()
  const receivers = new Set<() => void>()
  const flights = inFlight.get(media) ?? new Map<string, Flight>()
  inFlight.set(media, flights)
  let run = 0
  let uri: string | null = ports.kv.get(recordingKey)
  let upload: string | null = null
  let lag = 0
  let loudness = 0
  let opening = false
  let disposed = false
  let offer: { uri: string; text: string; lang: string; cancel(): void } | null = null
  let current: DictationState = {
    phase: 'idle',
    startedAt: null,
    note: null,
    error: null,
    canRetry: false,
    redo: null,
  }

  const set = (change: Partial<DictationState>) => {
    current = { ...current, ...change }
    for (const listener of [...listeners]) listener()
  }
  const idle = (error: string | null = null) => set({ phase: 'idle', startedAt: null, note: null, error, canRetry: false })
  const kept = (error: string, canRetry = true) => set({ phase: 'kept', startedAt: null, note: null, error, canRetry })
  const forget = () => {
    if (uri) media.discard(uri)
    uri = null
    ports.kv.remove(recordingKey)
  }
  const release = () => {
    const file = ports.kv.get(offerKey)
    if (file) media.discard(file)
    ports.kv.remove(offerKey)
  }
  const withdraw = () => {
    offer?.cancel()
    offer = null
    release()
    set({ redo: null })
  }
  const propose = (file: string, text: string, lang: string) => {
    ports.kv.set(offerKey, file)
    ports.kv.remove(recordingKey)
    uri = null
    offer = { uri: file, text, lang, cancel: ports.after(REDO_OFFER, withdraw) }
    set({ redo: lang })
  }

  const restore = () => {
    uri = ports.kv.get(recordingKey)
    if (uri && media.fileSize(uri) >= MIN_RECORDING) return kept('Recording kept')
    forget()
    idle()
  }
  const drop = () => {
    run++
    if (upload) media.cancelUpload(upload)
    forget()
    release()
    idle()
  }
  const track = (work: Promise<void>) => {
    const flight: Flight = {
      done: work.finally(() => {
        if (flights.get(recordingKey) === flight) flights.delete(recordingKey)
      }),
      drop,
    }
    flights.set(recordingKey, flight)
    return flight.done
  }

  const earlier = flights.get(recordingKey)
  if (earlier) {
    const mine = run
    set({ phase: 'transcribing' })
    void earlier.done.then(() => {
      if (mine === run) restore()
    })
  } else {
    release()
    restore()
  }

  const sleep = (ms: number) => new Promise<void>((resolve) => ports.after(ms, resolve))

  const status = async (server: Server, method: 'GET' | 'POST') => {
    try {
      const response = await ports.http({
        method,
        url: `${server.url}/api/transcribe${method === 'POST' ? '/warm' : ''}`,
        headers: { authorization: `Bearer ${server.token}` },
      })
      return replyOf(await response.text())
    } catch {
      return {}
    }
  }

  const wake = async (mine: number) => {
    const server = deps.server()
    if (!server) return
    const listening = () => mine === run && (current.phase === 'starting' || current.phase === 'recording')
    const settled = (reply: Record<string, unknown>) => {
      if (reply.ok === false) set({ note: reply.installed === false ? 'Whisper is not installed' : 'Whisper did not start' })
      else if (reply.loaded) set({ note: null })
      else return false
      return true
    }
    const first = await status(server, 'POST')
    if (!listening() || settled(first)) return
    set({ note: 'Whisper waking' })
    const deadline = ports.now() + WAKE_LIMIT
    while (ports.now() < deadline) {
      await sleep(WAKE_POLL)
      if (!listening()) return
      const reply = await status(server, 'GET')
      if (!listening() || settled(reply)) return
    }
    set({ note: 'Whisper did not wake up' })
  }

  const stopAfterSilence = async (mine: number) => {
    loudness = 0
    const startedAt = ports.now()
    const ear = createEar()
    for (;;) {
      await sleep(LISTEN_POLL)
      if (mine !== run || current.phase !== 'recording') return
      const now = ports.now()
      loudness = media.level()
      if (now - startedAt <= READY_CUE) continue
      const spokenAt = ear(loudness, now)
      if (spokenAt !== null && now - spokenAt >= SILENCE) return stop()
    }
  }

  const send = async (server: Server, file: string, query: string): Promise<UploadReply> => {
    const url = `${server.url}/api/transcribe?lag=${lag}${query}`
    upload = ports.newId()
    return media.upload(upload, file, url, authOf(server), () => {})
  }

  const sendSurvivingHiccup = async (mine: number, server: Server, file: string, query: string) => {
    try {
      return await send(server, file, query)
    } catch (error) {
      await sleep(HICCUP)
      if (mine !== run) throw error
      return send(server, file, query)
    }
  }

  const transcribe = async (retry: boolean) => {
    const mine = run
    const server = deps.server()
    set({ phase: 'transcribing', startedAt: null, note: null, error: null, canRetry: false })
    const file = uri
    if (!server || !file) return kept('Not transcribed — recording kept')
    try {
      const reply = await sendSurvivingHiccup(mine, server, file, retry ? '&retry=1' : '')
      if (mine !== run) return
      const body = replyOf(reply.body)
      if (reply.status === 200 && typeof body.text === 'string') {
        if (body.text) deps.deliver(body.text)
        const unsure = !!body.text && typeof body.hint === 'string' && !!body.hint
        if (unsure && !disposed) propose(file, body.text.trim(), body.hint as string)
        else forget()
        idle()
        if (body.text && !unsure && autoSends(ports.kv)) for (const receiver of [...receivers]) receiver()
      } else if (body.installed === false) kept('Whisper is not installed', false)
      else if (reply.status === 503) kept('Whisper did not start — recording kept')
      else if (reply.status === 401) kept('Not paired — recording kept')
      else kept('Not transcribed — recording kept')
    } catch {
      if (mine === run) kept('Not transcribed — recording kept')
    }
  }

  const rewrite = async (server: Server, { uri: file, text, lang }: { uri: string; text: string; lang: string }) => {
    const mine = run
    set({ phase: 'transcribing', error: null, redo: null })
    try {
      const reply = await sendSurvivingHiccup(mine, server, file, `&redo=1&lang=${encodeURIComponent(lang)}`)
      if (mine !== run) return
      const next = reply.status === 200 ? replyOf(reply.body).text : null
      const draft = deps.read()
      const at = placeOf(draft, text)
      if (typeof next !== 'string' || !next) idle(REDO_FAILED)
      else if (at < 0) idle(REDO_CHANGED)
      else {
        deps.write(draft.slice(0, at) + next + draft.slice(at + text.length))
        idle()
      }
    } catch {
      if (mine !== run) return
      idle(REDO_FAILED)
    }
    release()
  }

  const finish = async () => {
    const file = await media.stopRecording().catch(() => undefined)
    if (!file || file.size < MIN_RECORDING) {
      if (file) media.discard(file.uri)
      return false
    }
    uri = file.uri
    ports.kv.set(recordingKey, file.uri)
    return true
  }

  const cancelStart = () => {
    run++
    idle()
  }

  const stopAndSend = async () => {
    const mine = run
    set({ phase: 'transcribing', startedAt: null, note: null })
    const recorded = await finish()
    if (mine !== run) return forget()
    if (recorded) await transcribe(false)
    else idle()
  }

  const stop = async () => {
    if (current.phase === 'starting') return cancelStart()
    if (current.phase !== 'recording') return
    await track(stopAndSend())
  }

  const abandon = async () => {
    run++
    opening = true
    idle()
    const file = await media.stopRecording().catch(() => undefined)
    if (file) media.discard(file.uri)
    opening = false
  }

  const stopAndKeep = async () => {
    const mine = run
    set({ phase: 'kept', startedAt: null, note: null, canRetry: false })
    const recorded = await finish()
    if (mine !== run) return forget()
    if (recorded) kept('Recording stopped — recording kept')
    else idle()
  }

  const interrupt = async () => {
    if (current.phase === 'starting') return cancelStart()
    if (current.phase !== 'recording') return
    await track(stopAndKeep())
  }

  const unwatch = ports.phase.onChange((phase) => {
    if (phase === 'background' && current.phase === 'recording') void interrupt()
  })

  return {
    state: () => current,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    onDelivered(fn) {
      receivers.add(fn)
      return () => receivers.delete(fn)
    },
    level: () => (current.phase === 'recording' ? meterLevel(loudness) : 0),
    async start() {
      if (current.phase !== 'idle' || opening) return
      forget()
      withdraw()
      const mine = ++run
      const tapped = ports.now()
      set({ phase: 'starting', note: null, error: null })
      void wake(mine)
      opening = true
      try {
        const granted = await media.requestMicrophone()
        if (mine !== run) return
        if (!granted) return idle('Microphone not allowed')
        await media.startRecording(() => void interrupt())
        if (mine !== run) {
          const file = await media.stopRecording()
          if (file) media.discard(file.uri)
          return
        }
      } catch {
        if (mine === run) idle('The microphone did not start')
        return
      } finally {
        opening = false
      }
      lag = ports.now() - tapped
      set({ phase: 'recording', startedAt: ports.now() })
      if (ports.phase.current() === 'background') return interrupt()
      void stopAfterSilence(mine)
    },
    stop,
    interrupt,
    async retry() {
      if (current.phase !== 'kept' || !current.canRetry) return
      await track(transcribe(true))
    },
    async redo() {
      const server = deps.server()
      const offered = offer
      if (current.phase !== 'idle' || !offered || !server) return
      offered.cancel()
      offer = null
      await track(rewrite(server, offered))
    },
    discard() {
      if (current.phase === 'starting') return cancelStart()
      if (current.phase === 'recording') return void abandon()
      if (current.phase === 'idle') return withdraw()
      const flight = flights.get(recordingKey)
      if (flight && flight.drop !== drop) flight.drop()
      drop()
    },
    dispose() {
      disposed = true
      if (offer) withdraw()
      unwatch()
      void interrupt()
    },
  }
}
