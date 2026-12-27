import type { Api } from './api';
import type { KeyValue, Ports, Project, Server } from './contract';

export const ICON_SIZE = 108;
export const ICON_BYTES = 2 * 1024 * 1024;
export const ICONS_AT_ONCE = 3;

const FETCH_MS = 15_000;
const INDEX_KEY = 'icons';
const CHUNK = 0x8000;
const entryKey = (path: string) => `icon.${path}`;
const INK = '#f2f3f5';

export const iconOf = (project: Pick<Project, 'icon' | 'tech'> | null | undefined): string | null =>
  project?.icon || (project?.tech && project.tech !== 'other' ? `/icons/tech-${project.tech}.svg` : null);

const pathOf = (icon: string) => icon.split('?')[0]!;

export interface IconRenderer<T = unknown> {
  render(bytes: ArrayBuffer, svg: boolean, size: number): Promise<ArrayBuffer>;
  decode(png: ArrayBuffer): Promise<T>;
}

export interface Icons<T = unknown> {
  sync(server: Server, projects: Project[], online: boolean): void;
  get(icon: string | null | undefined): T | null;
  subscribe(fn: () => void): () => void;
}

export const NO_ICONS: Icons<never> = {
  sync: () => {},
  get: () => null,
  subscribe: () => () => {},
};

interface SavedIndex {
  url: string;
  paths: string[];
}

interface SavedIcon {
  icon: string;
  png: string;
}

const base64Of = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let at = 0; at < bytes.length; at += CHUNK) binary += String.fromCharCode(...bytes.subarray(at, at + CHUNK));
  return btoa(binary);
};

const inked = (svg: Uint8Array) => new TextEncoder().encode(new TextDecoder().decode(svg).replaceAll('currentColor', INK)).buffer;

const bytesOf = (text: string) => Uint8Array.from(atob(text), char => char.charCodeAt(0)).buffer;

export function createIcons<T>(
  ports: Pick<Ports, 'http' | 'after' | 'kv'>,
  api: (server: Server) => Pick<Api, 'iconUrl' | 'headers'>,
  renderer: IconRenderer<T>,
): Icons<T> {
  const kv: KeyValue = ports.kv;
  const listeners = new Set<() => void>();
  const ready = new Map<string, T>();
  const failed = new Set<string>();
  const queue = new Set<string>();
  const busy = new Set<string>();
  let wanted = new Set<string>();
  let server: Server | null = null;
  let online = false;
  let last = '';

  const read = <V>(key: string): V | null => {
    try {
      return JSON.parse(kv.get(key) ?? 'null') as V | null;
    } catch {
      return null;
    }
  };
  const index = (): SavedIndex | null => {
    const saved = read<SavedIndex>(INDEX_KEY);
    return Array.isArray(saved?.paths) ? saved : null;
  };
  const prune = (url: string, paths: Set<string>) => {
    const saved = index();
    if (!saved) return;
    const kept = saved.url === url ? saved.paths.filter(path => paths.has(path)) : [];
    if (kept.length === saved.paths.length) return;
    for (const path of saved.paths) if (!kept.includes(path)) kv.remove(entryKey(path));
    kv.set(INDEX_KEY, JSON.stringify({ url, paths: kept }));
  };
  const save = (url: string, icon: string, png: ArrayBuffer) => {
    const path = pathOf(icon);
    const paths = index()?.paths ?? [];
    try {
      if (!paths.includes(path)) kv.set(INDEX_KEY, JSON.stringify({ url, paths: [...paths, path] }));
      kv.set(entryKey(path), JSON.stringify({ icon, png: base64Of(png) }));
    } catch {
      return;
    }
  };

  const download = async (from: Server, icon: string) => {
    const { iconUrl, headers } = api(from);
    const abort = new AbortController();
    const cancel = ports.after(FETCH_MS, () => abort.abort());
    try {
      const response = await ports.http({ method: 'GET', url: iconUrl(icon), headers: headers(), signal: abort.signal });
      if (response.status !== 200) throw new Error(`Icon failed (HTTP ${response.status})`);
      const chunks: Uint8Array[] = [];
      let length = 0;
      for await (const chunk of response.stream()) {
        length += chunk.length;
        if (length > ICON_BYTES) {
          abort.abort();
          throw new Error('The icon is too large');
        }
        chunks.push(chunk);
      }
      const bytes = new Uint8Array(length);
      chunks.reduce((offset, chunk) => {
        bytes.set(chunk, offset);
        return offset + chunk.length;
      }, 0);
      const svg = (response.headers['content-type'] ?? '').startsWith('image/svg');
      return { bytes: svg ? inked(bytes) : bytes.buffer, svg };
    } finally {
      cancel();
    }
  };

  const show = (icon: string, image: T) => {
    ready.set(icon, image);
    for (const fn of [...listeners]) fn();
  };

  const load = async (from: Server, icon: string) => {
    const key = entryKey(pathOf(icon));
    const saved = index()?.url === from.url ? read<SavedIcon>(key) : null;
    if (saved?.icon === icon) {
      try {
        const image = await renderer.decode(bytesOf(saved.png));
        if (server?.url === from.url && wanted.has(icon)) show(icon, image);
        return;
      } catch {
        kv.remove(key);
      }
    }
    if (!online) return;
    const { bytes, svg } = await download(from, icon);
    const png = await renderer.render(bytes, svg, ICON_SIZE);
    const image = await renderer.decode(png);
    if (server?.url !== from.url || !wanted.has(icon)) return;
    save(from.url, icon, png);
    show(icon, image);
  };

  const pump = () => {
    for (const icon of queue) {
      if (!server || busy.size >= ICONS_AT_ONCE) return;
      queue.delete(icon);
      busy.add(icon);
      load(server, icon)
        .catch(() => {
          failed.add(icon);
        })
        .finally(() => {
          busy.delete(icon);
          pump();
        });
    }
  };

  return {
    sync(next, projects, live) {
      const icons = [...new Set(projects.flatMap(project => iconOf(project) ?? []))];
      const signature = JSON.stringify([next.url, next.token, live, icons]);
      if (live && !online) failed.clear();
      online = live;
      if (signature === last) return;
      last = signature;
      if (server && (server.url !== next.url || server.token !== next.token)) {
        failed.clear();
        if (server.url !== next.url) ready.clear();
      }
      server = next;
      wanted = new Set(icons);
      prune(next.url, new Set(icons.map(pathOf)));
      for (const icon of ready.keys()) if (!wanted.has(icon)) ready.delete(icon);
      queue.clear();
      for (const icon of wanted) if (!ready.has(icon) && !failed.has(icon) && !busy.has(icon)) queue.add(icon);
      pump();
    },
    get: icon => (icon ? (ready.get(icon) ?? null) : null),
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
