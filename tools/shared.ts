import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dir, '..');
const REPO = path.resolve(process.env.BEAST_DASH_REPO ?? path.join(ROOT, '..', 'beast-dashboard'));

export const SHARED = [
  { from: 'public/shared-chat.js', to: 'src/core/shared-chat.cjs' },
  { from: 'test/fixtures/app-contract.json', to: 'fixtures/app-contract.json' },
];

export const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

if (import.meta.main) {
  for (const { from, to } of SHARED) {
    const data = readFileSync(path.join(REPO, from));
    writeFileSync(path.join(ROOT, to), data);
    writeFileSync(path.join(ROOT, `${to}.sha256`), `${sha256(data)}\n`);
    console.log(`${to} ${sha256(data)}`);
  }
}
