import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { BUILD } from '../src/core/news';
import { HOST, PROJECT, UPDATE_KEYS } from '../src/core/updates';

const NEVER = '2100-01-01T00:00:00.000Z';

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

export const publicKey = (key: KeyObject) => createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');

const BASES = path.join(homedir(), '.local/share/beast-dash-mobile/ota');

function storeBuild(platform: 'ios' | 'android') {
  const build = Math.max(...readdirSync(BASES).filter(name => name.startsWith(`${platform}-`)).map(name => Number(name.slice(platform.length + 1))));
  const { fingerprint } = JSON.parse(readFileSync(path.join(BASES, `${platform}-${build}`, 'fingerprint.json'), 'utf8'));
  return { build, fingerprint };
}

export function pack(releases: string[], key: KeyObject, keys: Record<string, string>, now: Date) {
  const keyId = Object.keys(keys).find(id => keys[id] === publicKey(key));
  if (!keyId) throw new Error('The app does not know this signing key: see UPDATE_KEYS in src/core/updates.ts');
  const files: Record<string, string> = {};

  for (const dir of releases) {
    const manifest = JSON.parse(readFileSync(path.join(dir, 'release-manifest.json'), 'utf8'));
    const { launchAsset, platform, fingerprint } = manifest;
    const publish = (objectPath: string) => {
      const data = readFileSync(path.join(dir, objectPath));
      const name = `object/${sha256(data)}`;
      files[name] = data.toString('base64');
      return { url: `${HOST}${name}`, size: data.byteLength };
    };
    const release = {
      releaseId: manifest.releaseId,
      createdAt: now.toISOString(),
      rolloutPercent: 100,
      launchAsset: {
        sha256: launchAsset.sha256,
        rawSize: launchAsset.rawSize,
        compressedSize: launchAsset.compressedSize,
        encoding: launchAsset.encoding,
        url: publish(launchAsset.objectPath).url,
        patches: launchAsset.patches.map((p: any) => ({ algorithm: p.algorithm, fromSha256: p.fromSha256, toSha256: p.toSha256, ...publish(p.objectPath) })),
      },
      assets: manifest.assets.flatMap((asset: any) =>
        asset.kind === 'bitmap'
          ? Object.entries<any>(asset.variants).map(([scale, v]) => ({ name: asset.name, kind: 'bitmap', scale: Number(scale), sha256: v.sha256, ...publish(v.objectPath) }))
          : [{ name: asset.name, kind: 'font', scale: 0, sha256: asset.sha256, ...publish(asset.objectPath) }],
      ),
    };
    const payload = JSON.stringify({
      projectId: PROJECT,
      platform,
      channel: 'production',
      fingerprint,
      frameworkId: manifest.frameworkId,
      hbcVersion: manifest.hbcVersion,
      catalogVersion: Math.floor(now.getTime() / 1000),
      expiresAt: NEVER,
      revokedReleaseIds: [],
      releases: [release],
    });
    const signature = sign(null, Buffer.from(payload), key).toString('base64');
    files[`${PROJECT}/${platform}/production/${fingerprint}/catalog.json`] = Buffer.from(JSON.stringify({ schemaVersion: 1, keyId, signature, payload })).toString('base64');
  }
  return gzipSync(JSON.stringify({ files }), { level: 9 });
}

if (import.meta.main) {
  const stores = { ios: storeBuild('ios'), android: storeBuild('android') };
  const save = (file: string, named: object) => writeFileSync(file, `${JSON.stringify({ ...named, stores }, null, 2)}\n`);
  if (process.argv[2] === 'stores') {
    const file = process.argv[3]!;
    save(file, JSON.parse(readFileSync(file, 'utf8')));
    process.exit();
  }
  const [keyFile, out, url, ...releases] = process.argv.slice(2);
  if (!keyFile || !out || !url || !releases.length) throw new Error('Usage: bun tools/ota.ts <private key.pem> <output folder> <url of the pack> <bundle-ota output>...');
  const data = pack(releases, createPrivateKey(readFileSync(keyFile)), UPDATE_KEYS, new Date());
  writeFileSync(path.join(out, 'app-updates.json.gz'), data);
  save(path.join(out, 'app-update.json'), { build: BUILD, url, sha256: sha256(data) });
  console.log(`app-updates.json.gz: ${data.byteLength} bytes for ${releases.length} platforms, sha256 ${sha256(data)}`);
}
