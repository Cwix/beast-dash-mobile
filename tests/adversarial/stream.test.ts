import { expect, test } from 'bun:test';
import { applyOps } from '../../src/core/patch';
import { SseParser } from '../../src/core/sse';
import { cut, rng, seeds, type Rng } from './kit';

const CHARS = ['a', 'Ž', 'ć', '€', '🙂', '👩‍👩‍👧', '\u2028', '\u0085', '\uFEFF', '"', '\\', '\n', '\r', ':', ' ', 'data:', 'event: x'];
const word = (r: Rng, size: number) => Array.from({ length: r.int(size) }, () => r.pick(CHARS)).join('');

test('events survive a cut at every byte and any random cut, also inside a character', () => {
  for (const seed of seeds(300)) {
    const r = rng(seed);
    const eol = r.pick(['\n', '\r\n']);
    const sent = Array.from({ length: 1 + r.int(6) }, (_, i) => ({ name: r.pick(['state', 'patch', 'delta']), data: JSON.stringify({ i, text: word(r, 30) }) }));
    const wire = sent
      .map(({ name, data }) => `${r.chance(0.3) ? `: note ${word(r, 1)}${eol}` : ''}${r.chance(0.2) ? `id: 4${eol}` : ''}event:${r.chance(0.5) ? ' ' : ''}${name}${eol}data: ${data}${eol}${eol}`)
      .join('');
    const bytes = new TextEncoder().encode(wire);
    const parser = new SseParser();
    expect(cut(bytes, r, r.pick([1, 3, 40])).flatMap((part) => parser.push(part)), `seed ${seed}`).toEqual(sent);
  }
  const bytes = new TextEncoder().encode('event: delta\ndata: {"text":"č🙂€"}\n\n');
  for (let at = 0; at <= bytes.length; at++) {
    const parser = new SseParser();
    expect([...parser.push(bytes.slice(0, at)), ...parser.push(bytes.slice(at))], `cut at ${at}`).toEqual([{ name: 'delta', data: '{"text":"č🙂€"}' }]);
  }
});

test('a reused network buffer does not change bytes that already came', () => {
  const parser = new SseParser();
  const buffer = new Uint8Array(64);
  const events = [];
  for (const part of ['event: st', 'ate\ndata: {"a', '":1}\n\n']) {
    const { written } = new TextEncoder().encodeInto(part, buffer);
    events.push(...parser.push(buffer.subarray(0, written)));
    buffer.fill(120);
  }
  expect(events).toEqual([{ name: 'state', data: '{"a":1}' }]);
});

test('a half event at the end of a stream is never given out, and a stream with no end is refused', () => {
  const parser = new SseParser();
  expect(parser.push(new TextEncoder().encode('event: result\ndata: {"ev":"result"}\n'))).toEqual([]);
  for (const line of ['x', 'x: y\n', 'data: y\n', 'event: y\n']) {
    const chunk = new TextEncoder().encode(line.repeat(4096));
    const endless = new SseParser(1_000_000);
    let refused = false;
    let kept = 0;
    try {
      for (let i = 0; i < 400 && !refused; i++) endless.push(chunk);
    } catch {
      refused = true;
    }
    kept = JSON.stringify(endless).length;
    expect(refused || kept < 1000, `endless ${JSON.stringify(line)}`).toBe(true);
  }
});

test('a 4 MB event in small parts takes under a second', () => {
  const bytes = new TextEncoder().encode(`event: state\ndata: "${'č'.repeat(2_000_000)}"\n\n`);
  const parser = new SseParser();
  const start = performance.now();
  let count = 0;
  for (let at = 0; at < bytes.length; at += 1400) count += parser.push(bytes.subarray(at, at + 1400)).length;
  expect(count).toBe(1);
  expect(performance.now() - start).toBeLessThan(1000);
});

type Json = null | number | string | Json[] | { [key: string]: Json };
const KEYS = ['a', 'b', '0', '1', 'length', 'toString', 'hasOwnProperty', 'x.y', ''];
const HOSTILE = ['__proto__', 'constructor', 'prototype'];

const value = (r: Rng, depth: number): Json => {
  const kind = depth > 3 ? r.int(3) : r.int(5);
  if (kind === 0) return null;
  if (kind === 1) return r.int(9);
  if (kind === 2) return word(r, 3);
  if (kind === 3) return Array.from({ length: r.int(4) }, () => value(r, depth + 1));
  return Object.fromEntries(Array.from({ length: r.int(5) }, () => [r.pick(KEYS), value(r, depth + 1)]));
};

const reference = (state: Json, ops: unknown[][]): Json => {
  const next = structuredClone(state);
  const step = (at: unknown, key: string): unknown => {
    if (typeof at !== 'object' || at === null) throw new Error('nowhere');
    if (Array.isArray(at)) {
      if (!/^\d+$/.test(key) || Number(key) >= at.length) throw new Error('nowhere');
      return at[Number(key)];
    }
    if (!Object.hasOwn(at, key)) throw new Error('nowhere');
    return (at as Record<string, unknown>)[key];
  };
  for (const op of ops) {
    const path = (op[0] as (string | number)[]).map(String);
    if (!path.length || path.some((key) => HOSTILE.includes(key))) throw new Error('refused');
    const last = path.pop()!;
    const parent = path.reduce(step, next as unknown);
    if (typeof parent !== 'object' || parent === null) throw new Error('nowhere');
    if (Array.isArray(parent)) {
      step(parent, last);
      if (op.length < 2) throw new Error('nowhere');
      parent[Number(last)] = structuredClone(op[1]);
    } else if (op.length < 2) delete (parent as Record<string, unknown>)[last];
    else (parent as Record<string, unknown>)[last] = structuredClone(op[1]);
  }
  return next;
};

test('patches give what the server means, change nothing on failure, and never reach a prototype', () => {
  for (const seed of seeds(4000)) {
    const r = rng(seed);
    const state = { a: value(r, 0), b: value(r, 0) } as { [key: string]: Json };
    const paths: (string | number)[][] = [];
    const walk = (at: Json, path: (string | number)[]) => {
      if (path.length) paths.push(path);
      if (at && typeof at === 'object') for (const [key, child] of Object.entries(at)) walk(child, [...path, Array.isArray(at) && r.chance(0.5) ? Number(key) : key]);
    };
    walk(state, []);
    const ops = Array.from({ length: 1 + r.int(5) }, () => {
      const path = [...r.pick(paths)];
      if (r.chance(0.2)) path.push(r.pick(KEYS));
      if (r.chance(0.06)) path.splice(r.int(path.length + 1), 0, r.pick(HOSTILE));
      return r.chance(0.3) ? [path] : [path, value(r, 2)];
    });
    const before = JSON.stringify(state);
    const attempt = (fn: () => unknown) => {
      try {
        return JSON.stringify(fn());
      } catch {
        return 'refused';
      }
    };
    const wanted = attempt(() => reference(state, ops));
    expect(attempt(() => applyOps(state, JSON.parse(JSON.stringify(ops)))), `seed ${seed} ${JSON.stringify({ state, ops })}`).toBe(wanted);
    expect(JSON.stringify(state), `seed ${seed}`).toBe(before);
  }
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  for (const ops of [[[['__proto__', 'polluted'], 1]], [[['a', 'constructor', 'prototype', 'polluted'], 1]], [[[['__proto__'], 'polluted'], 1]], null, {}, [null], [[]], [[[]]], [['a', 1]], [[[null], 1]]]) {
    expect(() => applyOps({ a: {} }, ops), JSON.stringify(ops)).toThrow();
  }
  const carried = applyOps({ a: {} } as Record<string, unknown>, JSON.parse('[[["a"],{"__proto__":{"polluted":1}}],[["a","b"],2]]'));
  expect((carried.a as Record<string, unknown>).polluted).toBeUndefined();
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
});
