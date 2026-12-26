import { createRef, useLayoutEffect } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Keyboard, useKeyboardInset, type TextInputRef } from 'nitro-ui-renderer'
import { createAttachments } from '../../src/core/attachments'
import type { Ports } from '../../src/core/contract'
import { createDictation, type Recorder } from '../../src/core/dictation'
import { createOutbox } from '../../src/core/outbox'
import type { Pickers } from '../../src/ui/Attachments'
import { Composer } from '../../src/ui/Composer'
import { KeyboardInset } from '../../src/ui/KeyboardInset'

const KEYBOARD_TIMEOUT = 10000

const saved = new Map<string, string>()
const ports: Pick<Ports, 'http' | 'now' | 'after' | 'newId' | 'kv' | 'phase'> = {
  http: () => Promise.reject(new Error('offline')),
  now: () => Date.now(),
  after(ms, run) {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
  newId: () => 'one',
  kv: {
    get: (key) => saved.get(key) ?? null,
    set: (key, value) => {
      saved.set(key, value)
    },
    remove: (key) => {
      saved.delete(key)
    },
  },
  phase: { current: () => 'active', onChange: () => () => {} },
}

const media: Recorder & Pickers = {
  pickPhotos: async () => [],
  takePhoto: async () => [],
  pickFiles: async () => [],
  upload: async () => ({ status: 200, body: '{}' }),
  cancelUpload: () => {},
  discard: () => {},
  requestMicrophone: async () => false,
  startRecording: async () => {},
  stopRecording: async () => undefined,
  level: () => 0,
  fileSize: () => 0,
}

let inset = 0

function Probe() {
  const value = useKeyboardInset()
  useLayoutEffect(() => {
    inset = value
  }, [value])
  return null
}

const mount = async (session: string) => {
  const outbox = createOutbox({ ports, write: async () => ({ kind: 'unconfirmed', error: 'offline' }), link: () => 'offline' })
  const attachments = createAttachments(session, { media, server: () => null, newId: ports.newId })
  const dictation = createDictation(session, { media, ports, server: () => null, deliver: () => {}, replace: () => false })
  const input = createRef<TextInputRef>()
  outbox.setDraft(session, 'saved draft')
  await render(
    <KeyboardInset>
      <Probe />
      <Composer
        session={session}
        chat={{ send: (text, mode) => outbox.send(session, text, mode), stop: async () => {} }}
        outbox={outbox}
        attachments={attachments}
        dictation={dictation}
        media={media}
        working={false}
        inputRef={input}
      />
    </KeyboardInset>,
  )
  await waitFor(() => expect(input.current).not.toBe(null))
  return { outbox, input: input.current! }
}

describe('keyboard', () => {
  it('moves the text box above the keyboard and back', async () => {
    const { input } = await mount('harness-keyboard')
    input.focus()
    await waitFor(() => expect(inset).toBeGreaterThan(0), { timeout: KEYBOARD_TIMEOUT })
    Keyboard.dismiss()
    await waitFor(() => expect(inset).toBe(0), { timeout: KEYBOARD_TIMEOUT })
  })

  it('opens with the saved draft and takes back text the outbox returns', async () => {
    const { outbox, input } = await mount('harness-draft')
    expect(input.text).toBe('saved draft')
    outbox.setDraft('harness-draft', 'returned\nsaved draft')
    await waitFor(() => expect(input.text).toBe('returned\nsaved draft'))
  })
})
