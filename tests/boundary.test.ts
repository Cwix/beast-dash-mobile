import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const core = resolve(import.meta.dir, '../src/core');
const PACKAGES = ['marked'];
const IMPORT = /\b(?:from|import|require)\s*\(?\s*(['"`])([^'"`\s]+)\1/g;

const outside = (file: string, source: string) =>
  [...source.matchAll(IMPORT)]
    .map(match => match[2]!)
    .filter(name => (name.startsWith('.') ? relative(core, resolve(dirname(file), name)).startsWith('..') : !PACKAGES.includes(name)));

test('src/core imports nothing outside src/core except marked', () => {
  const files = readdirSync(core, { recursive: true, encoding: 'utf8' }).filter(name => /\.([cm]?ts|tsx|[cm]?js)$/.test(name));
  expect(files).toEqual(expect.arrayContaining(['contract.ts', 'shared-chat.cjs', 'shared-chat.d.cts']));
  const found = files.flatMap(name => outside(join(core, name), readFileSync(join(core, name), 'utf8')).map(target => `${name} -> ${target}`));
  expect(found).toEqual([]);
});

test('every way to import something from outside is seen', () => {
  const file = join(core, 'sample.ts');
  const lines = ["import { View } from 'nitro-ui'", "import '../ui/theme'", "const fs = require('node:fs')", "await import('react')", "export * from '../../tools/x'"];
  for (const line of lines) expect(outside(file, line)).toHaveLength(1);
  expect(outside(file, "import { Lexer } from 'marked'\nimport type { Turn } from './contract'")).toEqual([]);
});
