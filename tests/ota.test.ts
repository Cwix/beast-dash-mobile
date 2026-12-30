import { afterAll, expect, test } from 'bun:test';
import { createHash, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { HOST } from '../src/core/updates';
import { pack, publicKey } from '../tools/ota';

const root = mkdtempSync(path.join(tmpdir(), 'beast-ota-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const { privateKey } = generateKeyPairSync('ed25519');
const KEYS = { old: 'someone else', test: publicKey(privateKey) };

function release(platform: string) {
  const dir = path.join(root, platform);
  mkdirSync(path.join(dir, 'objects'), { recursive: true });
  for (const name of ['code', 'patch', 'image']) writeFileSync(path.join(dir, 'objects', name), `${platform} ${name}`);
  writeFileSync(path.join(dir, 'release-manifest.json'), JSON.stringify({
    releaseId: '26123101', platform, fingerprint: `f-${platform}`, frameworkId: 'fw', hbcVersion: 100,
    launchAsset: { sha256: 'raw', rawSize: 9, compressedSize: 5, encoding: 'gzip', objectPath: 'objects/code', patches: [{ algorithm: 'bsdiff-zlib', fromSha256: 'base', toSha256: 'raw', objectPath: 'objects/patch', size: 1 }] },
    assets: [{ kind: 'bitmap', name: 'logo', variants: { 2: { sha256: 'img', objectPath: 'objects/image' } } }],
  }));
  return dir;
}

test('both platforms are in one pack, signed, with every file under the hash of its bytes', () => {
  const now = new Date('2026-12-31T10:00:00Z');
  const { files } = JSON.parse(gunzipSync(pack([release('android'), release('ios')], privateKey, KEYS, now)).toString()) as { files: Record<string, string> };
  for (const platform of ['android', 'ios']) {
    const { keyId, signature, payload } = JSON.parse(Buffer.from(files[`beast/${platform}/production/f-${platform}/catalog.json`]!, 'base64').toString());
    expect(keyId).toBe('test');
    expect(verify(null, Buffer.from(payload), createPublicKey(privateKey), Buffer.from(signature, 'base64'))).toBe(true);
    const catalog = JSON.parse(payload);
    expect([catalog.platform, catalog.fingerprint, catalog.catalogVersion]).toEqual([platform, `f-${platform}`, now.getTime() / 1000]);
    const [{ launchAsset, assets }] = catalog.releases;
    for (const [item, name] of [[launchAsset, 'code'], [launchAsset.patches[0], 'patch'], [assets[0], 'image']]) {
      const data = Buffer.from(files[item.url.slice(HOST.length)]!, 'base64');
      expect(data.toString()).toBe(`${platform} ${name}`);
      expect(item.url).toBe(`${HOST}object/${createHash('sha256').update(data).digest('hex')}`);
    }
  }
  expect(Object.keys(files)).toHaveLength(8);
});

test('a key the app does not know signs nothing', () => {
  expect(() => pack([release('android')], generateKeyPairSync('ed25519').privateKey, KEYS, new Date())).toThrow('does not know this signing key');
});
