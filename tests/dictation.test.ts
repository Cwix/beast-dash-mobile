import { describe, expect, test } from 'bun:test'
import type { UploadReply } from '../src/core/attachments'
import type { HttpRequest, Phase, Server } from '../src/core/contract'
import { createDictation, languageName, meterLevel, setAutoSend, type DictationDeps, type Recorder } from '../src/core/dictation'

const server: Server = { url: 'https://dash.test', token: 'tok', deviceId: 'd1', name: 'Test' }

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

function setup(options: { granted?: boolean; size?: number; stored?: string; warm?: object[] } = {}) {
  const kv = new Map<string, string>(options.stored ? [['dictation.claude-demo', options.stored]] : [])
  const files = new Set<string>(options.stored ? [options.stored] : [])
  const uploads: { url: string; uri: string; reply(status: number, body: object): Promise<void>; fail(): Promise<void> }[] = []
  const requests: string[] = []
  const delivered: string[] = []
  const cancelled: string[] = []
  const timers: { at: number; fn: () => void }[] = []
  const warm = [...(options.warm ?? [{ ok: true, loaded: true }])]
  let now = 1000
  let phase: Phase = 'active'
  let onPhase: (next: Phase) => void = () => {}
  let interrupted: () => void = () => {}
  let recording: string | null = null
  let n = 0
  const box = { text: '' }
  const mic = { level: 0.25 }

  const media: Recorder = {
    requestMicrophone: async () => options.granted ?? true,
    startRecording: async (onInterrupted) => {
      interrupted = onInterrupted
      recording = `file:///rec/${++n}.m4a`
      files.add(recording)
    },
    stopRecording: async () => {
      if (!recording) return undefined
      const uri = recording
      recording = null
      return { uri, name: 'a.m4a', mime: 'audio/mp4', size: options.size ?? 40_000 }
    },
    level: () => mic.level,
    fileSize: (uri) => (files.has(uri) ? options.size ?? 40_000 : 0),
    discard: (uri) => files.delete(uri),
    upload: (_id, uri, url) =>
      new Promise<UploadReply>((resolve, reject) => {
        uploads.push({
          url,
          uri,
          async reply(status, body) {
            resolve({ status, body: JSON.stringify(body) })
            await flush()
          },
          async fail() {
            reject(new Error('lost'))
            await flush()
          },
        })
      }),
    cancelUpload: (id) => cancelled.push(id),
  }

  const deps: DictationDeps = {
    media,
    server: () => server,
    deliver: (text) => {
      delivered.push(text)
      box.text = [box.text.trimEnd(), text].filter(Boolean).join(' ')
    },
    read: () => box.text,
    write: (text) => {
      box.text = text
    },
    ports: {
      now: () => now,
      after: (ms, fn) => {
        const timer = { at: now + ms, fn }
        timers.push(timer)
        return () => timers.splice(timers.indexOf(timer), 1)
      },
      newId: () => `id${++n}`,
      kv: { get: (key) => kv.get(key) ?? null, set: (key, value) => void kv.set(key, value), remove: (key) => void kv.delete(key) },
      phase: {
        current: () => phase,
        onChange: (fn) => {
          onPhase = fn
          return () => {}
        },
      },
      http: async (req: HttpRequest) => {
        requests.push(`${req.method} ${req.url.slice(server.url.length)}`)
        const body = warm.length > 1 ? warm.shift() : warm[0]
        return { status: 200, headers: {}, text: async () => JSON.stringify(body), stream: async function* () {} }
      },
    },
  }

  const advance = async (ms: number) => {
    const end = now + ms
    for (;;) {
      await flush()
      const next = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      timers.splice(timers.indexOf(next), 1)
      now = next.at
      next.fn()
    }
    now = end
    await flush()
  }

  return {
    dictation: createDictation('claude-demo', deps),
    deps,
    uploads,
    requests,
    delivered,
    cancelled,
    box,
    mic,
    files,
    kv,
    advance,
    interrupt: async () => {
      interrupted()
      await flush()
    },
    background: async () => {
      phase = 'background'
      onPhase(phase)
      await flush()
    },
  }
}

const record = async (t: ReturnType<typeof setup>) => {
  await t.dictation.start()
  await t.advance(3000)
  const stopped = t.dictation.stop()
  await flush()
  return { stopped }
}

describe('dictation', () => {
  test('warms Whisper at the start and puts the text in the box', async () => {
    const t = setup()
    await record(t)
    expect(t.requests).toEqual(['POST /api/transcribe/warm'])
    expect(t.uploads[0]!.url).toBe('https://dash.test/api/transcribe?lag=0')
    expect(t.dictation.state().phase).toBe('transcribing')
    expect(t.files.size).toBe(1)
    await t.uploads[0]!.reply(200, { text: 'hello' })
    expect(t.delivered).toEqual(['hello'])
    expect(t.dictation.state()).toMatchObject({ phase: 'idle', error: null })
    expect(t.files.size).toBe(0)
    expect(t.kv.has('dictation.claude-demo')).toBe(false)
  })

  test('says that Whisper is waking until it has loaded', async () => {
    const t = setup({ warm: [{ ok: true, loaded: false }, { ok: true, loaded: false }, { ok: true, loaded: true }] })
    await t.dictation.start()
    await flush()
    expect(t.dictation.state().note).toBe('Whisper waking')
    await t.advance(800)
    expect(t.dictation.state().note).toBeNull()
    expect(t.requests).toEqual(['POST /api/transcribe/warm', 'GET /api/transcribe', 'GET /api/transcribe'])
  })

  test('sends no language, also after Serbian was chosen in an older version', async () => {
    const t = setup()
    t.kv.set('vlang.claude-demo', 'sr')
    const next = createDictation('claude-demo', t.deps)
    await record({ ...t, dictation: next })
    expect(t.uploads[0]!.url).not.toContain('lang=')
  })

  const hinted = async () => {
    const t = setup()
    t.box.text = 'first'
    await record(t)
    await t.uploads[0]!.reply(200, { text: 'dobar dan', hint: 'sr' })
    return t
  }

  test('a close call keeps the recording and offers a redo', async () => {
    const t = await hinted()
    expect(t.dictation.state()).toMatchObject({ phase: 'idle', error: null, redo: 'sr' })
    expect(t.box.text).toBe('first dobar dan')
    expect(t.files.size).toBe(1)
    expect(t.kv.has('dictation.claude-demo')).toBe(false)
  })

  test('Redo sends the same recording as that language and replaces the text', async () => {
    const t = await hinted()
    t.box.text += ' and more'
    const again = t.dictation.redo()
    void t.dictation.redo()
    await flush()
    expect(t.uploads.length).toBe(2)
    expect(t.uploads[1]!.uri).toBe(t.uploads[0]!.uri)
    expect(t.uploads[1]!.url).toBe('https://dash.test/api/transcribe?lag=0&redo=1&lang=sr')
    await t.uploads[1]!.reply(200, { text: 'добар дан' })
    await again
    expect(t.box.text).toBe('first добар дан and more')
    expect(t.dictation.state()).toMatchObject({ phase: 'idle', error: null, redo: null })
    expect(t.files.size).toBe(0)
  })

  test('a redo replaces the dictated words, not a longer word typed after them', async () => {
    for (const [said, typed] of [['test', ' testing'], ['caf', ' café'], ['test', ' éttest'], ['Is it (a+b)?', ' yes']] as const) {
      const t = setup()
      t.box.text = 'first'
      await record(t)
      await t.uploads[0]!.reply(200, { text: said, hint: 'sr' })
      t.box.text += typed
      void t.dictation.redo()
      await flush()
      await t.uploads[1]!.reply(200, { text: 'better' })
      expect(t.box.text).toBe(`first better${typed}`)
    }
  })

  test('a redo leaves a longer word that took the place of the dictated one', async () => {
    const t = await hinted()
    t.box.text = 'first dobar dante'
    void t.dictation.redo()
    await flush()
    await t.uploads[1]!.reply(200, { text: 'better' })
    expect(t.box.text).toBe('first dobar dante')
    expect(t.dictation.state().error).toBe('The text was already changed, so it was left as it is')
  })

  test('a failed redo keeps the first text', async () => {
    const t = await hinted()
    void t.dictation.redo()
    await flush()
    await t.uploads[1]!.reply(503, { ok: false })
    expect(t.box.text).toBe('first dobar dan')
    expect(t.dictation.state()).toMatchObject({ phase: 'idle', error: 'Not transcribed — try again', redo: null })
    expect(t.files.size).toBe(0)
  })

  test('a redo leaves a text that was sent meanwhile', async () => {
    const t = await hinted()
    t.box.text = ''
    void t.dictation.redo()
    await flush()
    await t.uploads[1]!.reply(200, { text: 'добар дан' })
    expect(t.box.text).toBe('')
    expect(t.dictation.state().error).toBe('The text was already changed, so it was left as it is')
    expect(t.files.size).toBe(0)
  })

  test('the recording is discarded when the offer is dismissed, expires, or a new one starts', async () => {
    const dismissed = await hinted()
    dismissed.dictation.discard()
    expect(dismissed.dictation.state().redo).toBeNull()
    expect(dismissed.files.size).toBe(0)

    const expired = await hinted()
    await expired.advance(12000)
    expect(expired.dictation.state().redo).toBeNull()
    expect(expired.files.size).toBe(0)

    const replaced = await hinted()
    await replaced.dictation.start()
    expect(replaced.dictation.state().redo).toBeNull()
    expect([...replaced.files]).toHaveLength(1)
    expect(replaced.files.has(replaced.uploads[0]!.uri)).toBe(false)

    const closed = await hinted()
    closed.dictation.dispose()
    expect(closed.files.size).toBe(0)
  })

  test('a recording left on offer when the app was killed is discarded', async () => {
    const t = await hinted()
    const next = createDictation('claude-demo', t.deps)
    expect(next.state()).toMatchObject({ phase: 'idle', redo: null })
    expect(t.files.size).toBe(0)
  })

  test('the language of the offer has a name without Intl.DisplayNames', () => {
    const names = Intl.DisplayNames
    Object.assign(Intl, { DisplayNames: undefined })
    expect([languageName('sr'), languageName('xx')]).toEqual(['Serbian', 'xx'])
    Object.assign(Intl, { DisplayNames: names })
    expect(languageName('sr')).toBe('Serbian')
  })

  test('discard while recording drops it and the microphone can start again', async () => {
    const t = setup()
    await t.dictation.start()
    t.dictation.discard()
    expect(t.dictation.state().phase).toBe('idle')
    await flush()
    expect(t.files.size).toBe(0)
    expect(t.uploads.length).toBe(0)
    await t.dictation.start()
    expect(t.dictation.state().phase).toBe('recording')
  })

  test('under 2000 bytes sends nothing', async () => {
    const t = setup({ size: 1999 })
    await record(t)
    expect(t.uploads.length).toBe(0)
    expect(t.dictation.state().phase).toBe('idle')
    expect(t.files.size).toBe(0)
  })

  test('503 keeps the recording and Try again sends it with retry', async () => {
    const t = setup()
    await record(t)
    await t.uploads[0]!.reply(503, { ok: false, installed: true, error: 'whisper did not start' })
    expect(t.dictation.state()).toMatchObject({ phase: 'kept', canRetry: true, error: 'Whisper did not start — recording kept' })
    expect(t.files.size).toBe(1)
    const again = t.dictation.retry()
    await flush()
    expect(t.uploads[1]!.uri).toBe(t.uploads[0]!.uri)
    expect(t.uploads[1]!.url).toContain('&retry=1')
    await t.uploads[1]!.reply(200, { text: 'there it is' })
    await again
    expect(t.delivered).toEqual(['there it is'])
    expect(t.files.size).toBe(0)
  })

  test('503 from a server without Whisper offers no retry', async () => {
    const t = setup()
    await record(t)
    await t.uploads[0]!.reply(503, { ok: false, installed: false })
    expect(t.dictation.state()).toMatchObject({ phase: 'kept', canRetry: false, error: 'Whisper is not installed' })
    expect(t.files.size).toBe(1)
  })

  test('a lost connection is tried once more, then the recording is kept', async () => {
    const t = setup()
    await record(t)
    await t.uploads[0]!.fail()
    await t.advance(1500)
    expect(t.uploads.length).toBe(2)
    await t.uploads[1]!.fail()
    expect(t.dictation.state()).toMatchObject({ phase: 'kept', canRetry: true, error: 'Not transcribed — recording kept' })
    expect(t.files.size).toBe(1)
  })

  test('a kept recording is offered again after the app is killed', async () => {
    const t = setup({ stored: 'file:///rec/old.m4a' })
    expect(t.dictation.state()).toMatchObject({ phase: 'kept', canRetry: true })
    await t.dictation.start()
    expect(t.files.size).toBe(1)
    void t.dictation.retry()
    await flush()
    expect(t.uploads[0]!.uri).toBe('file:///rec/old.m4a')
  })

  test('a phone call stops the recording and keeps it', async () => {
    const t = setup()
    await t.dictation.start()
    await t.interrupt()
    expect(t.dictation.state()).toMatchObject({ phase: 'kept', canRetry: true })
    expect(t.uploads.length).toBe(0)
    expect(t.files.size).toBe(1)
  })

  test('going to the background stops the recording and keeps it', async () => {
    const t = setup()
    await t.dictation.start()
    await t.background()
    expect(t.dictation.state()).toMatchObject({ phase: 'kept', error: 'Recording stopped — recording kept' })
    expect(t.files.size).toBe(1)
  })

  test('discard cancels the upload and ignores a late answer', async () => {
    const t = setup()
    await record(t)
    t.dictation.discard()
    expect(t.cancelled.length).toBe(1)
    await t.uploads[0]!.reply(200, { text: 'late' })
    expect(t.delivered).toEqual([])
    expect(t.files.size).toBe(0)
    expect(t.dictation.state().phase).toBe('idle')
  })

  test('a new screen follows a transcription that is still running and can discard it', async () => {
    const t = setup()
    await record(t)
    t.dictation.dispose()
    const next = createDictation('claude-demo', t.deps)
    expect(next.state().phase).toBe('transcribing')
    next.discard()
    expect(t.cancelled.length).toBe(1)
    await t.uploads[0]!.reply(200, { text: 'late' })
    expect(t.delivered).toEqual([])
    expect(t.files.size).toBe(0)
    expect(next.state().phase).toBe('idle')
  })

  test('two and a half seconds of silence after speech stop the recording', async () => {
    const t = setup()
    await t.dictation.start()
    await t.advance(2000)
    t.mic.level = 0
    await t.advance(2000)
    expect(t.dictation.state().phase).toBe('recording')
    await t.advance(600)
    expect(t.dictation.state().phase).toBe('transcribing')
    await t.uploads[0]!.reply(200, { text: 'hello' })
    expect(t.delivered).toEqual(['hello'])
    expect(t.uploads.length).toBe(1)
  })

  test('text that arrived is announced once, after it is in the box', async () => {
    const t = setup()
    const seen: string[] = []
    setAutoSend(t.deps.ports.kv, true)
    const off = t.dictation.onDelivered(() => seen.push(t.box.text))
    await record(t)
    await t.uploads[0]!.reply(200, { text: 'hello' })
    expect(seen).toEqual(['hello'])
    off()
    await record(t)
    await t.uploads[1]!.reply(200, { text: 'again' })
    expect(seen).toEqual(['hello'])
  })

  test('auto-send is off until it is turned on', async () => {
    const t = setup()
    let announced = 0
    t.dictation.onDelivered(() => announced++)
    await record(t)
    await t.uploads[0]!.reply(200, { text: 'hello' })
    expect(announced).toBe(0)
    expect(t.box.text).toBe('hello')
    setAutoSend(t.deps.ports.kv, true)
    await record(t)
    await t.uploads[1]!.reply(200, { text: 'again' })
    expect(announced).toBe(1)
  })

  test('no words, a failure or an unsure language is not announced', async () => {
    for (const [status, body] of [[200, { text: '' }], [500, {}], [200, { text: 'zdravo', hint: 'sr' }]] as const) {
      const t = setup()
      let announced = 0
      setAutoSend(t.deps.ports.kv, true)
      t.dictation.onDelivered(() => announced++)
      await record(t)
      await t.uploads[0]!.reply(status, body)
      expect(announced).toBe(0)
    }
  })

  test('a short pause and quieter speech keep the recording going', async () => {
    const t = setup()
    await t.dictation.start()
    await t.advance(1000)
    t.mic.level = 0
    await t.advance(2000)
    for (let i = 0; i < 10; i++) {
      t.mic.level = 0.06
      await t.advance(300)
      t.mic.level = 0.002
      await t.advance(700)
    }
    expect(t.dictation.state().phase).toBe('recording')
  })

  const talk = async (t: ReturnType<typeof setup>, voice: number, noise: number, seconds: number) => {
    for (let i = 0; i < seconds * 2; i++) {
      t.mic.level = i % 3 === 2 ? voice / 2 : voice
      await t.advance(300)
      t.mic.level = noise
      await t.advance(200)
    }
  }

  test('steady and uneven background noise after speech counts as silence', async () => {
    for (const noise of [0.002, 0.02, 0.04]) {
      const t = setup()
      t.mic.level = noise
      await t.dictation.start()
      await t.advance(1500)
      await talk(t, 0.25, noise, 5)
      expect(t.dictation.state().phase).toBe('recording')
      for (let i = 0; i < 28 && t.dictation.state().phase === 'recording'; i++) {
        t.mic.level = noise * (i % 4 === 0 ? 1.5 : 1)
        await t.advance(100)
      }
      expect(t.dictation.state().phase).toBe('transcribing')
    }
  })

  const say = async (t: ReturnType<typeof setup>, level: number, ms: number) => {
    t.mic.level = level
    await t.advance(ms)
  }

  test('a knock before the first word does not stop the recording', async () => {
    const t = setup()
    t.mic.level = 0.002
    await t.dictation.start()
    for (let i = 0; i < 5; i++) {
      await say(t, 0.002, 2000)
      await say(t, 0.3, 120)
    }
    await say(t, 0.002, 5000)
    expect(t.dictation.state().phase).toBe('recording')
  })

  test('softer speech after a cough or a loud start is not cut off', async () => {
    for (const [loud, ms] of [[0.8, 300], [0.25, 5000]] as const) {
      const t = setup()
      t.mic.level = 0.002
      await t.dictation.start()
      await say(t, 0.002, 1500)
      await say(t, loud, ms)
      await talk(t, 0.03, 0.002, 20)
      expect(t.dictation.state().phase).toBe('recording')
      await say(t, 0.002, 3000)
      expect(t.dictation.state().phase).toBe('transcribing')
    }
  })

  test('one short word at once is enough to stop after it', async () => {
    const t = setup()
    await t.dictation.start()
    await say(t, 0.2, 900)
    await say(t, 0.002, 2900)
    expect(t.dictation.state().phase).toBe('transcribing')
  })

  test('the microphone level has one reader', async () => {
    const t = setup()
    let reads = 0
    t.deps.media.level = () => {
      reads++
      return 0.25
    }
    await t.dictation.start()
    await t.advance(300)
    const before = reads
    expect(t.dictation.level()).toBeCloseTo(1, 5)
    expect(reads).toBe(before)
  })

  test('long speech over background noise is not cut off', async () => {
    const t = setup()
    t.mic.level = 0.04
    await t.dictation.start()
    await t.advance(1500)
    await talk(t, 0.25, 0.04, 120)
    expect(t.dictation.state().phase).toBe('recording')
  })

  test('background noise alone does not stop the recording before the first word', async () => {
    const t = setup()
    await t.dictation.start()
    for (let i = 0; i < 200; i++) {
      t.mic.level = i % 5 === 0 ? 0.06 : 0.04
      await t.advance(100)
    }
    expect(t.dictation.state().phase).toBe('recording')
  })

  test('silence before the first word, or only the ready sound, does not stop the recording', async () => {
    const t = setup()
    await t.dictation.start()
    await t.advance(300)
    t.mic.level = 0
    await t.advance(20_000)
    expect(t.dictation.state().phase).toBe('recording')
    expect(t.uploads.length).toBe(0)
  })

  test('silence in a new recording is not counted from the one before', async () => {
    const t = setup()
    await t.dictation.start()
    await t.advance(1000)
    t.dictation.discard()
    await flush()
    t.mic.level = 0
    await t.dictation.start()
    await t.advance(10_000)
    expect(t.dictation.state().phase).toBe('recording')
  })

  test('stop before the microphone is open records nothing', async () => {
    const t = setup()
    const started = t.dictation.start()
    await t.dictation.stop()
    await started
    expect(t.dictation.state().phase).toBe('idle')
    expect(t.files.size).toBe(0)
  })

  test('a refused microphone says so', async () => {
    const t = setup({ granted: false })
    await t.dictation.start()
    expect(t.dictation.state()).toMatchObject({ phase: 'idle', error: 'Microphone not allowed' })
  })

  test('the level follows the web meter', () => {
    expect(meterLevel(0)).toBe(0)
    expect(meterLevel(0.25)).toBeCloseTo(1, 5)
    expect(meterLevel(0.04)).toBeCloseTo(0.38, 5)
  })
})
