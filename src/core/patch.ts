const REFUSED = new Set(['__proto__', 'constructor', 'prototype']);

type Container = Record<string, unknown> | unknown[];

export class PatchError extends Error {
  override name = 'PatchError';
}

export function applyOps<T extends object>(state: T, ops: unknown): T {
  if (!Array.isArray(ops)) throw new PatchError('A patch needs a list of ops');
  const copies = new Set<unknown>();
  const own = <V extends object>(value: V): V => {
    if (copies.has(value)) return value;
    const copy = (Array.isArray(value) ? [...value] : { ...value }) as V;
    copies.add(copy);
    return copy;
  };
  const next = own(state);
  for (const op of ops) {
    const path = pathOf(op);
    const last = path.pop()!;
    let parent = next as Container;
    for (const key of path) {
      const child = own(childOf(parent, key));
      put(parent, key, child);
      parent = child;
    }
    if (op.length > 1) put(parent, last, op[1]);
    else if (Array.isArray(parent)) throw new PatchError('A patch cannot delete a list entry');
    else delete parent[last];
  }
  return next;
}

function pathOf(op: unknown): string[] {
  const path: unknown = Array.isArray(op) ? op[0] : null;
  if (!Array.isArray(path) || !path.length) throw new PatchError('An op needs a path');
  return path.map(part => {
    if (typeof part !== 'string' && typeof part !== 'number') throw new PatchError('A path has only names and numbers');
    const key = String(part);
    if (REFUSED.has(key)) throw new PatchError('A path has a refused name');
    return key;
  });
}

function childOf(parent: Container, key: string): Container {
  const child = Array.isArray(parent) ? parent[indexOf(parent, key)] : Object.hasOwn(parent, key) ? parent[key] : null;
  if (typeof child !== 'object' || child === null) throw new PatchError('A path leads nowhere');
  return child as Container;
}

function put(parent: Container, key: string, value: unknown): void {
  if (Array.isArray(parent)) parent[indexOf(parent, key)] = value;
  else parent[key] = value;
}

function indexOf(list: unknown[], key: string): number {
  const index = /^\d+$/.test(key) ? Number(key) : -1;
  if (index < 0 || index >= list.length) throw new PatchError('A path leads nowhere');
  return index;
}
