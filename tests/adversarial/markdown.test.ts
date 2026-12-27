import { expect, test } from 'bun:test';
import { blocksOf } from '../../src/core/markdown';
import { rng, seeds, type Rng } from './kit';
import { PATTERNS } from './slow-parse';

const PIECES = [
  'word', 'čaša', '🙂', ' ', ' ', '\n', '\n\n', '**', '*', '_', '~~', '`', '```', '```js\n', '~~~', '[', ']', '(', ')', '![', '](', 'http://a.b/c',
  'javascript:alert(1)', '<b>', '</b>', '<script>', '<!--', '-->', '|', '|-|-|', '\n|a|b|\n|-|-|\n|c|d|\n', '- ', '\n- ', '\n  - ', '\n1. ', '- [ ] ', '- [x] ',
  '> ', '\n> ', '# ', '\n## ', '---', '\n===\n', '\\', '&amp;', '&#0;', '\t', '    ', '\r\n', '\r', '\0', '\u2028', '\ud800', '[a]: b\n', '/tmp/x.png', '~/y.jpg', '$&', '__proto__',
];

const DROPPED_BY_DESIGN = ['```', '```js\n', '~~~', '](', '|', '|-|-|', '\n|a|b|\n|-|-|\n|c|d|\n', '[a]: b\n', '\\'];
const KEPT = [...PIECES.filter((piece) => !DROPPED_BY_DESIGN.includes(piece)), '\n```\n', '\n~~~\n'];

const text = (r: Rng, size: number) => Array.from({ length: r.int(size) }, () => r.pick(PIECES)).join('');

const strings = (value: unknown, key: string, out: string[] = []): string[] => {
  if (Array.isArray(value)) for (const item of value) strings(item, key, out);
  else if (value && typeof value === 'object')
    for (const [name, item] of Object.entries(value)) {
      if (name === key && typeof item === 'string') out.push(item);
      strings(item, key, out);
    }
  return out;
};

const everyText = (value: unknown, out: string[] = []): string[] => {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) everyText(item, out);
  return out;
};

test('any mix of markdown parses, is repeatable, and links only to the web or to a file', () => {
  for (const seed of seeds(1500)) {
    const source = text(rng(seed), 60);
    let blocks;
    try {
      blocks = blocksOf(source);
    } catch (error) {
      throw new Error(`seed ${seed}: ${error} in ${JSON.stringify(source)}`);
    }
    const before = JSON.stringify(blocks);
    expect(JSON.stringify(blocksOf(source)), `seed ${seed}`).toBe(before);
    for (const link of strings(blocks, 'link')) expect(link, `seed ${seed}`).toMatch(/^(https?:\/\/|~?\/)/i);
  }
});

test('no word of a message disappears', () => {
  const missing: string[] = [];
  for (const seed of seeds(1500)) {
    const r = rng(seed);
    let count = 0;
    const source = Array.from({ length: 1 + r.int(40) }, () => (r.chance(0.4) ? `w${seed}x${count++}e` : r.pick(KEPT))).join('');
    const shown = everyText(blocksOf(source)).join('\n');
    for (let i = 0; i < count; i++) if (!shown.includes(`w${seed}x${i}e`)) missing.push(`seed ${seed} word ${i}: ${JSON.stringify(source)}`);
  }
  expect(missing.slice(0, 5)).toEqual([]);
});

test('growing text one piece at a time never throws and ends the same as parsing it whole', () => {
  for (const seed of seeds(60)) {
    const source = text(rng(seed), 80);
    for (let i = 0; i <= source.length; i += 3) blocksOf(source.slice(0, i));
    const grown = JSON.stringify(blocksOf(source));
    blocksOf('other');
    expect(JSON.stringify(blocksOf(`${source}\n\nlast words`)).length).toBeGreaterThan(0);
    expect(JSON.stringify(blocksOf(source)), `seed ${seed}`).toBe(grown);
  }
});

const run = async (name: string) => {
  const child = Bun.spawn([process.execPath, `${import.meta.dir}/slow-parse.ts`, name, String(131072)], { stdout: 'pipe', stderr: 'pipe' });
  const timer = setTimeout(() => child.kill(9), 5000);
  const out = await new Response(child.stdout).text();
  await child.exited;
  clearTimeout(timer);
  const steps = out.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as { n: number; ms?: number; thrown?: string });
  const last = steps.at(-1);
  if (last?.thrown) return `${name}: throws at ${last.n} characters (${last.thrown})`;
  if (last?.n !== 131072) return `${name}: over 5 s past ${last?.n ?? 0} characters (${last?.ms ?? '?'} ms there)`;
  return last.ms! > 1500 ? `${name}: ${last.ms} ms for ${last.n} characters` : null;
};

test('128 KB of anything parses in under 1.5 s', async () => {
  const names = Object.keys(PATTERNS);
  const bad: string[] = [];
  const worker = async () => {
    for (let name = names.pop(); name; name = names.pop()) {
      const result = await run(name);
      if (result) bad.push(result);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  expect(bad.sort()).toEqual([]);
}, 60000);
