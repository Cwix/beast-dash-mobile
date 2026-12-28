import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHARED, sha256 } from '../tools/shared';

const root = join(import.meta.dir, '..');

test.each(SHARED.map(file => file.to))('%s is the copy that tools/shared.ts wrote', to => {
  expect(sha256(readFileSync(join(root, to)))).toBe(readFileSync(join(root, `${to}.sha256`), 'utf8').trim());
});
