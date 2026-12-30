import type { Api } from './api';
import type { Server } from './contract';

export const PROJECT = 'beast';
export const HOST = 'https://beast.invalid/';
export const UPDATE_KEYS: Record<string, string> = { '1': 'uiYdTwNAHIUoerLFWpeAea4Sod2SxTzjOZU4VmKxrVc=' };

type Dashboard = Pick<Server, 'url' | 'token'>;

export interface UpdateStatus {
  kind: 'unknown' | 'checking' | 'current' | 'downloading' | 'ready' | 'store' | 'insecure' | 'undone' | 'unnamed' | 'failed';
  latest: number | null;
}

export interface Installed {
  platform: 'ios' | 'android';
  fingerprint: string;
  staged: string;
  failed: string[];
  take: (server: Dashboard) => Promise<void>;
}

export interface Updates {
  build: number;
  status(): UpdateStatus;
  subscribe(listener: () => void): () => void;
  started(): void;
  check(server: Dashboard, api: Pick<Api, 'appVersions'>): Promise<void>;
  restart(): void;
}

const UNKNOWN: UpdateStatus = { kind: 'unknown', latest: null };

export const NO_UPDATES: Updates = {
  build: 0,
  status: () => UNKNOWN,
  subscribe: () => () => {},
  started: () => {},
  check: async () => {},
  restart: () => {},
};

export function createUpdates({ build, installed, started, restart }: {
  build: number;
  installed: () => Installed | null;
  started: () => void;
  restart: () => void;
}): Updates {
  const listeners = new Set<() => void>();
  let status = UNKNOWN;
  let busy = false;

  const show = (kind: UpdateStatus['kind'], latest = status.latest) => {
    status = { kind, latest };
    for (const listener of [...listeners]) listener();
  };

  const run = async (server: Dashboard, api: Pick<Api, 'appVersions'>) => {
    const app = installed();
    if (!app) return;
    show('checking');
    const reply = await api.appVersions();
    if (!reply.ok) return show(reply.status === 404 ? 'unnamed' : 'failed', null);
    const store = reply.data.stores[app.platform];
    const own = store.fingerprint === app.fingerprint;
    if (!own && store.build > build) return show('store', store.build);
    const latest = reply.data.build;
    if (!own || latest <= build) return show('current', build);
    const staged = () => installed()?.staged === String(latest);
    if (staged()) return show('ready', latest);
    if (app.failed.includes(String(latest))) return show('undone', latest);
    if (!server.url.startsWith('https://')) return show('insecure', latest);
    show('downloading', latest);
    await app.take(server);
    show(staged() ? 'ready' : 'failed');
  };

  return {
    build,
    status: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    started,
    async check(server, api) {
      if (busy) return;
      busy = true;
      try {
        await run(server, api);
      } catch {
        show('failed');
      } finally {
        busy = false;
      }
    },
    restart,
  };
}
