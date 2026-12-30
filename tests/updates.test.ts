import { describe, expect, test } from 'bun:test';
import type { Reply } from '../src/core/api';
import type { AppVersions } from '../src/core/contract';
import { createUpdates, type Installed } from '../src/core/updates';

const HOME = { url: 'https://dash.example', token: 't' };
const said = (data: AppVersions): Reply<AppVersions> => ({ ok: true, status: 200, data });
const versions = (build: number, store = 5, fingerprint = 'mine') => said({ build, stores: { ios: { build: store, fingerprint }, android: { build: 1, fingerprint: 'other' } } });

function rig(reply: Reply<AppVersions>, app: Partial<Installed> = {}) {
  const phone: Installed = { platform: 'ios', fingerprint: 'mine', staged: '', failed: [], take: async () => void (phone.staged = '6'), ...app };
  const seen: string[] = [];
  const updates = createUpdates({ build: 5, installed: () => phone, started: () => {}, restart: () => {} });
  updates.subscribe(() => seen.push(updates.status().kind));
  const check = (url = HOME.url) => updates.check({ ...HOME, url }, { appVersions: async () => reply });
  return { updates, seen, check };
}

describe('updates of the app', () => {
  test('a newer JavaScript version is taken and waits for a restart', async () => {
    const { updates, seen, check } = rig(versions(6));
    await check();
    expect(seen).toEqual(['checking', 'downloading', 'ready']);
    expect(updates.status()).toEqual({ kind: 'ready', latest: 6 });
    await check();
    expect(seen.slice(3)).toEqual(['checking', 'ready']);
  });

  test('a version that changed the native part sends to the store and downloads nothing', async () => {
    const { updates, seen, check } = rig(versions(7, 7, 'newer'));
    await check();
    expect(seen).toEqual(['checking', 'store']);
    expect(updates.status().latest).toBe(7);
  });

  test('a dashboard that is behind the phone asks for nothing', async () => {
    for (const reply of [versions(5), versions(4), versions(4, 4, 'older'), versions(6, 4, 'older')]) {
      const { updates, check } = rig(reply);
      await check();
      expect(updates.status()).toEqual({ kind: 'current', latest: 5 });
    }
  });

  test('an update that did not start is not offered again', async () => {
    const { updates, check } = rig(versions(6), { failed: ['6'] });
    await check();
    expect(updates.status().kind).toBe('undone');
  });

  test('an address without https says so, and the store is still offered', async () => {
    const js = rig(versions(6));
    await js.check('http://dash.example');
    expect(js.updates.status().kind).toBe('insecure');
    const native = rig(versions(7, 7, 'newer'));
    await native.check('http://dash.example');
    expect(native.updates.status().kind).toBe('store');
  });

  test('a download that fails, or brings nothing, can be tried again', async () => {
    const broken = rig(versions(6), { take: async () => { throw new Error('no network') } });
    await broken.check();
    expect(broken.updates.status()).toEqual({ kind: 'failed', latest: 6 });
    const empty = rig(versions(6), { take: async () => {} });
    await empty.check();
    expect(empty.updates.status().kind).toBe('failed');
  });

  test('a dashboard that names no version is told apart from one that does not answer', async () => {
    const old = rig({ ok: false, failure: 'refused', status: 404, error: 'no' });
    await old.check();
    expect(old.updates.status().kind).toBe('unnamed');
    const away = rig({ ok: false, failure: 'lost', status: null, error: 'no' });
    await away.check();
    expect(away.updates.status().kind).toBe('failed');
  });

  test('two checks at once ask once', async () => {
    const { seen, check } = rig(versions(5));
    await Promise.all([check(), check()]);
    expect(seen).toEqual(['checking', 'current']);
  });
});
