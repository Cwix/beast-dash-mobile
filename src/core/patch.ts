import SHARED_CHAT from './shared-chat.cjs';

export class PatchError extends Error {
  override name = 'PatchError';
}

export function applyOps<T extends object>(state: T, ops: unknown): T {
  try {
    return SHARED_CHAT.applyOps(state, ops);
  } catch (error) {
    throw new PatchError((error as Error).message);
  }
}
