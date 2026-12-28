import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD, createNews, RELEASES } from '../src/core/news';

const memory = (seen?: number) => {
  const map = new Map<string, string>(seen === undefined ? [] : [['news.seen', String(seen)]]);
  return { get: (key: string) => map.get(key) ?? null, set: (key: string, value: string) => void map.set(key, value), remove: (key: string) => void map.delete(key) };
};

describe("what's new", () => {
  test('has an entry for the Android build that is about to ship', () => {
    const gradle = readFileSync(join(import.meta.dir, '../android/app/build.gradle.kts'), 'utf8');
    expect(BUILD).toBe(Number(/versionCode = (\d+)/.exec(gradle)![1]));
  });

  test('lists the newest build first and leaves no entry empty', () => {
    const builds = RELEASES.map(({ build }) => build);
    expect(builds).toEqual([...new Set(builds)].sort((a, b) => b - a));
    expect(RELEASES.filter(({ items }) => items.length === 0)).toEqual([]);
  });

  test('is unread after an update until it is read, and tells the screen once', () => {
    const kv = memory(RELEASES[1]!.build);
    const news = createNews(kv);
    let calls = 0;
    news.subscribe(() => calls++);
    news.firstRun();
    expect(news.unread()).toBe(true);
    news.read();
    news.read();
    expect([news.unread(), calls]).toEqual([false, 1]);
    expect(createNews(kv).unread()).toBe(false);
  });

  test('is unread for a phone paired before the list existed, and read for a new one', () => {
    expect(createNews(memory()).unread()).toBe(true);
    const fresh = createNews(memory());
    fresh.firstRun();
    expect(fresh.unread()).toBe(false);
  });
});
