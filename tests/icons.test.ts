import { describe, expect, test } from 'bun:test';
import { createApi } from '../src/core/api';
import type { HttpRequest, KeyValue, Project, Server }from '../src/core/contract';
import { createIcons, iconOf, ICON_BYTES, ICON_SIZE, ICONS_AT_ONCE } from '../src/core/icons';
import { trackedKv } from '../src/core/newchat';

const HOME: Server = { url: 'https://home.ts.net', token: 'home', deviceId: 'home', name: 'home.ts.net' };
const OTHER: Server = { url: 'https://other.ts.net', token: 'other', deviceId: 'other', name: 'other.ts.net' };

const project = (id: string, icon: string | null = `/api/icon/${id}?v=1`): Project => ({ id, name: id, path: `/${id}`, icon });
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
const text = (bytes: ArrayBuffer) => new TextDecoder().decode(bytes);
const memory = (): KeyValue & { stored: Map<string, string> } => {
  const stored = new Map<string, string>();
  return {
    stored,
    get: key => stored.get(key) ?? null,
    set: (key, value) => {
      stored.set(key, value);
    },
    remove: key => {
      stored.delete(key);
    },
  };
};

function setup(kv = memory()) {
  const requests: HttpRequest[] = [];
  const rendered: [string, boolean, number][] = [];
  const answers = { status: 200, type: 'image/png', fails: false, broken: false, size: 0, held: false };
  const held: (() => void)[] = [];
  const ports = {
    kv,
    after: () => () => {},
    async http(request: HttpRequest) {
      requests.push(request);
      if (answers.held) await new Promise<void>(resolve => held.push(resolve));
      if (answers.fails) throw new Error('No connection');
      const body = answers.size ? new Uint8Array(answers.size) : new TextEncoder().encode(request.url);
      return {
        status: answers.status,
        headers: { 'content-type': answers.type },
        text: async () => '',
        async *stream() {
          yield body.subarray(0, 4);
          yield body.subarray(4);
        },
      };
    },
  };
  const icons = createIcons(ports, server => createApi(ports, server), {
    async render(bytes, svg, size) {
      if (answers.broken) throw new Error('Not an image');
      rendered.push([text(bytes), svg, size]);
      return new TextEncoder().encode(`png of ${text(bytes)}`).buffer;
    },
    decode: async png => text(png),
  });
  return { icons, kv, requests, rendered, answers, held };
}

describe('icons', () => {
  test('an icon is fetched once, with the token, and tells those who listen', async () => {
    const { icons, requests, rendered } = setup();
    let told = 0;
    icons.subscribe(() => told++);
    const projects = [project('a'), project('b', null), { id: 'c', name: 'c', path: '/c' }];
    icons.sync(HOME, projects, true);
    expect(icons.get(projects[0]!.icon)).toBeNull();
    await settle();
    icons.sync(HOME, projects, true);
    icons.sync(HOME, [...projects, project('d', null)], true);
    await settle();
    expect(requests.map(request => [request.url, request.headers])).toEqual([['https://home.ts.net/api/icon/a?v=1', { authorization: 'Bearer home' }]]);
    expect(rendered).toEqual([['https://home.ts.net/api/icon/a?v=1', false, ICON_SIZE]]);
    expect(icons.get(projects[0]!.icon)).toBe('png of https://home.ts.net/api/icon/a?v=1');
    expect(icons.get(null)).toBeNull();
    expect(told).toBe(1);
  });

  test('an svg answer is rendered as svg', async () => {
    const { icons, rendered, answers } = setup();
    answers.type = 'image/svg+xml';
    icons.sync(HOME, [project('a')], true);
    await settle();
    expect(rendered[0]![1]).toBe(true);
  });

  test('a project without its own icon gets the one of its technology, once and in a light ink', async () => {
    const { icons, requests, rendered, answers } = setup();
    answers.type = 'image/svg+xml';
    const next = { ...project('a', null), tech: 'next-currentColor' };
    icons.sync(HOME, [next, { ...next, id: 'b' }, { ...next, id: 'c', tech: 'other' }], true);
    await settle();
    expect(requests.map(request => request.url)).toEqual(['https://home.ts.net/icons/tech-next-currentColor.svg']);
    expect(rendered).toEqual([['https://home.ts.net/icons/tech-next-#f2f3f5.svg', true, ICON_SIZE]]);
    expect(icons.get(iconOf(next))).not.toBeNull();
    expect(iconOf({ ...next, icon: '/api/icon/a?v=1' })).toBe('/api/icon/a?v=1');
  });

  test('no more than three at a time', async () => {
    const { icons, requests, answers, held } = setup();
    answers.held = true;
    const projects = ['a', 'b', 'c', 'd', 'e'].map(id => project(id));
    icons.sync(HOME, projects, true);
    await settle();
    expect(requests).toHaveLength(ICONS_AT_ONCE);
    answers.held = false;
    for (const release of held) release();
    await settle();
    expect(requests).toHaveLength(5);
    for (const one of projects) expect(icons.get(one.icon)).not.toBeNull();
  });

  test('a saved icon is shown after a restart without a request, also offline', async () => {
    const first = setup();
    first.icons.sync(HOME, [project('a')], true);
    await settle();
    const second = setup(first.kv);
    second.icons.sync(HOME, [project('a')], false);
    await settle();
    expect(second.requests).toEqual([]);
    expect(second.rendered).toEqual([]);
    expect(second.icons.get('/api/icon/a?v=1')).toBe('png of https://home.ts.net/api/icon/a?v=1');
  });

  test('offline asks for nothing and fetches when the link is back', async () => {
    const { icons, requests } = setup();
    icons.sync(HOME, [project('a')], false);
    await settle();
    expect(requests).toEqual([]);
    icons.sync(HOME, [project('a')], true);
    await settle();
    expect(requests).toHaveLength(1);
  });

  test('a new version replaces the old entry and a gone icon is dropped', async () => {
    const { icons, kv, requests } = setup();
    icons.sync(HOME, [project('a'), project('b')], true);
    await settle();
    icons.sync(HOME, [project('a', '/api/icon/a?v=2')], true);
    await settle();
    expect(requests).toHaveLength(3);
    expect(icons.get('/api/icon/a?v=1')).toBeNull();
    expect(icons.get('/api/icon/a?v=2')).not.toBeNull();
    expect([...kv.stored.keys()].sort()).toEqual(['icon./api/icon/a', 'icons']);
    expect(JSON.parse(kv.stored.get('icon./api/icon/a')!).icon).toBe('/api/icon/a?v=2');
  });

  for (const [name, change] of [
    ['a refused request', { status: 401 }],
    ['no connection', { fails: true }],
    ['a broken image', { broken: true }],
    ['an icon that is too large', { size: ICON_BYTES + 1 }],
  ] as const) {
    test(`${name} is not tried again until the link is back`, async () => {
      const { icons, kv, requests, answers } = setup();
      Object.assign(answers, change);
      icons.sync(HOME, [project('a')], true);
      await settle();
      icons.sync(HOME, [project('a'), project('d', null)], true);
      await settle();
      expect(requests).toHaveLength(1);
      expect(icons.get('/api/icon/a?v=1')).toBeNull();
      expect(kv.stored.size).toBe(0);
      icons.sync(HOME, [project('a')], false);
      icons.sync(HOME, [project('a')], true);
      await settle();
      expect(requests).toHaveLength(2);
      const next = setup(kv);
      next.icons.sync(HOME, [project('a')], true);
      await settle();
      expect(next.requests).toHaveLength(1);
    });
  }

  test('another server gets nothing of the first', async () => {
    const { icons, kv, requests } = setup();
    icons.sync(HOME, [project('a'), project('b')], true);
    await settle();
    icons.sync(OTHER, [project('a')], true);
    await settle();
    expect(requests.at(-1)!.url).toBe('https://other.ts.net/api/icon/a?v=1');
    expect(icons.get('/api/icon/a?v=1')).toBe('png of https://other.ts.net/api/icon/a?v=1');
    expect(kv.stored.has('icon./api/icon/b')).toBe(false);
  });

  test('unpairing removes the saved icons', async () => {
    const kv = memory();
    const tracked = trackedKv(kv);
    const { icons } = setup({ ...kv, ...tracked });
    icons.sync(HOME, [project('a')], true);
    await settle();
    expect(kv.stored.size).toBeGreaterThan(0);
    tracked.wipe();
    expect(kv.stored.size).toBe(0);
  });
});
