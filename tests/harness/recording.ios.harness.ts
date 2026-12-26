import { BDMedia } from 'app-bdmedia'
import { expect, it, waitFor } from 'nitro-ui-harness'

it('records with the microphone and keeps the file until it is discarded', async () => {
  const media = new BDMedia()
  expect(await media.stopRecording()).toBeUndefined()
  expect(await media.requestMicrophone()).toBe(true)
  await media.startRecording(() => {})
  await new Promise((done) => setTimeout(done, 1500))
  expect(media.level()).toBeGreaterThanOrEqual(0)
  const file = await media.stopRecording()
  if (!file) throw new Error('No recording')
  expect(file.mime).toBe('audio/mp4')
  expect(file.size).toBeGreaterThan(0)
  expect(media.fileSize(file.uri)).toBe(file.size)
  media.discard(file.uri)
  await waitFor(() => expect(media.fileSize(file.uri)).toBe(0))
}, 15000)
