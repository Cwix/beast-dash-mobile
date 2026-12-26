import { addressOf } from './client';
import type { Ports, Server } from './contract';
import { PUSH_OFF_MS } from './newchat';

export interface PairLink {
  address: string;
  code: string;
}

export interface PendingLink extends PairLink {
  id: number;
}

export interface PairLinks {
  current(): PendingLink | null;
  subscribe(fn: () => void): () => void;
  receive(url: string): void;
  setBusy(busy: boolean): void;
  edited(): void;
  clear(): void;
}

export interface MoveOptions {
  ports: Pick<Ports, 'secrets' | 'after'>;
  from: Server;
  pushOff(): Promise<unknown>;
  pushBack(): void;
  wanted(): boolean;
}

const SHAPE = /^beastdash:\/\/pair\?address=([^&#]+)&code=([2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4})$/;
const ORIGIN = /^https:\/\/[a-z0-9.:[\]-]{1,253}$/;

const decoded = (text: string): string | null => {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
};

export function parsePairLink(url: string): PairLink | null {
  const [, raw, code] = SHAPE.exec(url) ?? [];
  if (!raw || !code) return null;
  const address = decoded(raw);
  if (address === null || encodeURIComponent(address) !== raw) return null;
  if (!ORIGIN.test(address) || addressOf(address) !== address) return null;
  return { address, code };
}

export function createPairLinks(): PairLinks {
  const listeners = new Set<() => void>();
  let link: PendingLink | null = null;
  let count = 0;
  let busy = false;
  let changed = false;

  const set = (next: PendingLink | null) => {
    link = next;
    changed = false;
    for (const fn of [...listeners]) fn();
  };

  return {
    current: () => link,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    receive(url) {
      const next = parsePairLink(url);
      if (!next || busy) return;
      if (!changed && link?.address === next.address && link.code === next.code) return;
      set({ ...next, id: ++count });
    },
    setBusy(next) {
      busy = next;
    },
    edited() {
      changed = true;
    },
    clear() {
      if (link) set(null);
    },
  };
}

export function moveSecrets({ ports, from, pushOff, pushBack, wanted }: MoveOptions): Ports['secrets'] {
  const check = () => {
    if (!wanted()) throw new Error('Cancelled');
  };
  return {
    read: () => ports.secrets.read(),
    async write(next) {
      check();
      if (next?.url === from.url) return ports.secrets.write(next);
      let cancel = () => {};
      const late = new Promise<void>(resolve => {
        cancel = ports.after(PUSH_OFF_MS, resolve);
      });
      await Promise.race([Promise.resolve().then(pushOff).catch(() => {}), late]);
      cancel();
      try {
        check();
        await ports.secrets.write(next);
      } catch (error) {
        pushBack();
        throw error;
      }
    },
  };
}
