import { expect, test } from 'bun:test';
import { createAttachments, type PickedFile, type UploadReply } from '../../src/core/attachments';
import type { OutboxItem } from '../../src/core/contract';
import { MIN_RECORDING, createDictation, type Recorder } from '../../src/core/dictation';
import { Kv, SERVER, TOKEN, rng, seeds, settle, world, type Rng } from './kit';

const CHAT = 'claude-one';
const item = (text: string, state: OutboxItem['state']): OutboxItem => ({ id: 'o', session: CHAT, text, mode: 'now', state, at: 0, error: null });

interface Upload {
  id: string;
  uri: string;
  url: string;
  settle(reply: UploadReply | Error): void;
}

const transfers = () => {
  const open: Upload[] = [];
  const cancelled: string[] = [];
  const discarded: string[] = [];
  return {
    open, cancelled, discarded,
    upload: (id: string, uri: string, url: string) =>
      new Promise<UploadReply>((resolve, reject) => {
        open.push({ id, uri, url, settle: (reply) => (reply instanceof Error ? reject(reply) : resolve(reply)) });
      }),
    cancelUpload: (id: string) => { cancelled.push(id); },
    discard: (uri: string) => { discarded.push(uri); },
  };
};

test('random adding, removing, failing and sending: a message has each file once and nothing removed', async () => {
  for (const seed of seeds(300)) {
    const r = rng(seed);
    const media = transfers();
    let ids = 0;
    const box = createAttachments(CHAT, { media, server: () => SERVER, newId: () => `u-${++ids}` });
    const sent: string[] = [];
    let files = 0;
    let shownAtSend: string[] | null = null;
    for (let i = 0; i < 40; i++) {
      const act = r.pick(['add', 'add', 'reply', 'reply', 'reply', 'fail', 'retry', 'remove', 'send', 'cancel', 'late'] as const);
      if (act === 'add') box.add([{ uri: `f-${++files}`, name: `n ${files}.png`, size: 10, mime: 'image/png' } satisfies PickedFile]);
      if ((act === 'reply' || act === 'fail' || act === 'late') && media.open.length) {
        const [one] = media.open.splice(act === 'late' ? media.open.length - 1 : r.int(media.open.length), 1);
        one!.settle(act === 'fail' ? new Error('lost') : { status: 200, body: JSON.stringify({ ok: true, path: `/up/<${one!.uri}>` }) });
      }
      if (act === 'retry') for (const one of box.list()) box.retry(one.id);
      if (act === 'remove' && box.list().length) box.remove(r.pick(box.list()).id);
      if (act === 'cancel') box.cancelSend();
      if (act === 'send') {
        const state = r.pick(['sent', 'sent', 'failed', 'unconfirmed'] as const);
        void box.send(() => 'look', async (message) => {
          shownAtSend = box.list().map((one) => `/up/<${one.uri}>`);
          const paths = message.match(/\/up\/<[^>]+>/g) ?? [];
          expect(paths.toSorted(), `seed ${seed}`).toEqual(shownAtSend.toSorted());
          if (state !== 'failed') sent.push(...paths);
          return item(message, state);
        });
      }
      await settle(3);
    }
    expect(new Set(sent).size, `seed ${seed}`).toBe(sent.length);
    for (const one of box.list()) expect(media.discarded.includes(one.uri), `seed ${seed} ${one.uri} still listed but deleted`).toBe(false);
  }
}, 20000);

test('a file whose path is the start of a path in the text is still sent', async () => {
  const media = transfers();
  const box = createAttachments(CHAT, { media, server: () => SERVER, newId: () => 'u' });
  box.add([{ uri: 'f', name: 'a.png', size: 10, mime: 'image/png' }]);
  media.open[0]!.settle({ status: 200, body: '{"ok":true,"path":"/up/a.png"}' });
  await settle();
  let message = '';
  await box.send(() => 'compare with /up/a.png.old', async (text) => item((message = text), 'sent'));
  expect(message).toMatch(/\/up\/a\.png($|\s)/);
});

const phoneOf = (r: Rng | null, kv = new Kv(), files = new Map<string, number>()) => {
  const w = world(() => ({ json: { ok: true, loaded: true } }), { kv });
  const media = transfers();
  const text: string[] = [];
  let recording: string | null = null;
  let count = files.size;
  const recorder: Recorder = {
    ...media,
    discard: (uri) => { files.delete(uri); },
    requestMicrophone: async () => true,
    startRecording: async () => { recording = `rec-${++count}`; },
    stopRecording: async () => {
      if (!recording) return undefined;
      const uri = recording;
      recording = null;
      const size = r?.chance(0.2) ? MIN_RECORDING - 1 : 50_000;
      files.set(uri, size);
      return { uri, name: uri, size, mime: 'audio/mp4' };
    },
    level: () => 0.2,
    fileSize: (uri) => files.get(uri) ?? 0,
  };
  const start = () => createDictation(CHAT, { media: recorder, ports: w.ports, server: () => SERVER, deliver: (one) => { text.push(one); }, read: () => text.join(' '), write: () => {} });
  return { ...w, media, files, text, start };
};

test('random recording, stopping, background, failures and retries: each recording gives its text at most once and is never lost', async () => {
  for (const seed of seeds(300)) {
    const r = rng(seed);
    const p = phoneOf(r);
    const d = p.start();
    for (let i = 0; i < 40; i++) {
      const act = r.pick(['start', 'start', 'stop', 'stop', 'wait', 'reply', 'reply', 'empty', 'fail', '503', 'retry', 'background', 'active', 'interrupt'] as const);
      if (act === 'start') void d.start();
      if (act === 'stop') void d.stop();
      if (act === 'interrupt') void d.interrupt();
      if (act === 'retry') void d.retry();
      if (act === 'wait') await p.clock.advance(r.pick([10, 500, 2000]));
      if (act === 'background' || act === 'active') p.phase.set(act);
      const one = ['reply', 'empty', 'fail', '503'].includes(act) ? p.media.open.shift() : undefined;
      if (one) one.settle(act === 'fail' ? new Error('lost') : { status: act === '503' ? 503 : 200, body: JSON.stringify(act === '503' ? { ok: false } : { ok: true, text: act === 'empty' ? '' : `text of ${one.uri}` }) });
      await settle(4);
    }
    expect(new Set(p.text).size, `seed ${seed}: ${p.text}`).toBe(p.text.length);
    const kept = p.kv.data.get(`dictation.${CHAT}`);
    if (d.state().phase === 'kept' && d.state().canRetry) expect(p.files.has(kept!), `seed ${seed}`).toBe(true);
  }
}, 20000);

test('leaving the chat while a recording is being written, and coming back, gives the text once', async () => {
  const p = phoneOf(null);
  const first = p.start();
  await first.start();
  await p.clock.advance(3000);
  void first.stop();
  await settle();
  first.dispose();
  const second = p.start();
  void second.retry();
  await settle();
  for (const one of p.media.open.splice(0)) one.settle({ status: 200, body: '{"ok":true,"text":"buy milk"}' });
  await settle();
  expect(p.text).toEqual(['buy milk']);
});

test('leaving the chat while a recording is being written does not leave a recording that can never be sent', async () => {
  const p = phoneOf(null);
  const first = p.start();
  await first.start();
  await p.clock.advance(3000);
  void first.stop();
  await settle();
  first.dispose();
  const second = p.start();
  p.media.open.shift()!.settle({ status: 200, body: '{"ok":true,"text":"buy milk"}' });
  await settle();
  expect(p.text).toEqual(['buy milk']);
  if (second.state().phase === 'kept') expect(p.files.size).toBe(1);
});

test('killed at any moment after the recording ended, the recording is offered again', async () => {
  const p = phoneOf(null);
  const d = p.start();
  await d.start();
  await p.clock.advance(3000);
  void d.stop();
  await settle();
  const next = phoneOf(null, p.kv.copy(), new Map(p.files)).start();
  expect(next.state()).toMatchObject({ phase: 'kept', canRetry: true });
});

test('the token is in no upload address, state or saved value', async () => {
  const p = phoneOf(null);
  const d = p.start();
  await d.start();
  await p.clock.advance(3000);
  void d.stop();
  await settle();
  const urls = p.media.open.map((one) => one.url);
  p.media.open.shift()!.settle({ status: 500, body: `{"error":"${TOKEN}"}` });
  await settle();
  const box = createAttachments(CHAT, { media: p.media, server: () => SERVER, newId: () => 'u' });
  box.add([{ uri: 'f', name: 'a.png', size: 10, mime: 'image/png' }]);
  urls.push(p.media.open[0]!.url, ...p.net.calls.map((call) => call.url));
  p.media.open.shift()!.settle(new Error(`Bearer ${TOKEN}`));
  await settle();
  expect(JSON.stringify([urls, d.state(), box.list(), p.kv.dump()])).not.toContain(TOKEN);
});
