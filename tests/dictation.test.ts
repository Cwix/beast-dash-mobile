import { describe, expect, test } from 'bun:test'
import type { UploadReply } from '../src/core/attachments'
import type { HttpRequest, Phase, Server } from '../src/core/contract'
import { createDictation, languageName, meterLevel,type DictationDeps, type Recorder } from '../src/core/dictation'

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
    level: () => 0.25,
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
