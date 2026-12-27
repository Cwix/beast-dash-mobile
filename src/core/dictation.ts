import { authOf, replyOf, type PickedFile, type Transfer, type UploadReply } from './attachments'
import type { Ports, Server } from './contract'

export const MIN_RECORDING = 2000
const WAKE_LIMIT = 45000
const WAKE_POLL = 400
const HICCUP = 1500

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
}

export interface Dictation {
  state(): DictationState
  subscribe(fn: () => void): () => void
  level(): number
  start(): Promise<void>
  stop(): Promise<void>
  interrupt(): Promise<void>
  retry(): Promise<void>
  discard(): void
  dispose(): void
}

export interface DictationDeps {
  media: Recorder
  ports: Pick<Ports, 'http' | 'now' | 'after' | 'newId' | 'kv' | 'phase'>
  server(): Server | null
  deliver(text: string): void
}

export const meterLevel = (level: number) => Math.min(1, Math.max(0, Math.sqrt(level) * 2.4 - 0.1))

interface Flight {
  done: Promise<void>
  drop(): void
}

const inFlight = new WeakMap<Recorder, Map<string, Flight>>()

export function createDictation(session: string, deps: DictationDeps): Dictation {
  const { media, ports } = deps
  const recordingKey = `dictation.${session}`
  const listeners = new Set<() => void>()
  const flights = inFlight.get(media) ?? new Map<string, Flight>()
  inFlight.set(media, flights)
  let run = 0
  let uri: string | null = ports.kv.get(recordingKey)
  let upload: string | null = null
  let lag = 0
  let opening = false
  let current: DictationState = {
    phase: 'idle',
    startedAt: null,
    note: null,
    error: null,
    canRetry: false,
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
  } else restore()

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

  const send = async (server: Server, file: string, retry: boolean): Promise<UploadReply> => {
    const url = `${server.url}/api/transcribe?lag=${lag}&lang=en${retry ? '&retry=1' : ''}`
    upload = ports.newId()
    return media.upload(upload, file, url, authOf(server), () => {})
  }

  const sendSurvivingHiccup = async (mine: number, server: Server, file: string, retry: boolean) => {
    try {
      return await send(server, file, retry)
    } catch (error) {
      await sleep(HICCUP)
      if (mine !== run) throw error
      return send(server, file, retry)
    }
  }

  const transcribe = async (retry: boolean) => {
    const mine = run
    const server = deps.server()
    set({ phase: 'transcribing', startedAt: null, note: null, error: null, canRetry: false })
    if (!server || !uri) return kept('Not transcribed — recording kept')
    try {
      const reply = await sendSurvivingHiccup(mine, server, uri, retry)
      if (mine !== run) return
      const body = replyOf(reply.body)
      if (reply.status === 200 && typeof body.text === 'string') {
        if (body.text) deps.deliver(body.text)
        forget()
        idle()
      } else if (body.installed === false) kept('Whisper is not installed', false)
      else if (reply.status === 503) kept('Whisper did not start — recording kept')
      else if (reply.status === 401) kept('Not paired — recording kept')
      else kept('Not transcribed — recording kept')
    } catch {
      if (mine === run) kept('Not transcribed — recording kept')
    }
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
    level: () => (current.phase === 'recording' ? meterLevel(media.level()) : 0),
    async start() {
      if (current.phase !== 'idle' || opening) return
      forget()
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
      if (ports.phase.current() === 'background') await interrupt()
    },
    stop,
    interrupt,
    async retry() {
      if (current.phase !== 'kept' || !current.canRetry) return
      await track(transcribe(true))
    },
    discard() {
      if (current.phase === 'starting') return cancelStart()
      if (current.phase === 'recording') return void abandon()
      if (current.phase !== 'kept' && current.phase !== 'transcribing') return
      const flight = flights.get(recordingKey)
      if (flight && flight.drop !== drop) flight.drop()
      drop()
    },
    dispose() {
      unwatch()
      void interrupt()
    },
  }
}
