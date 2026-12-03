import { LIVE } from './release';
import type { Stores } from './stores';

/** Stores whose manifest reads lag writes, like Workers KV across locations. */
export interface LaggingStores extends Stores {
  /** How many reads of `manifest:live` after each write still return the previous value. Changeable mid-test. */
  lag: number;
}

/**
 * Wrap `stores` so that after each put of `manifest:live`, the next `lag` gets return the value it replaced.
 * Tests use it to reproduce KV's propagation delay, which Miniflare's consistent storage hides.
 */
export function laggingManifests(stores: Stores, lag: number): LaggingStores {
  let stale: string | null = null;
  let remaining = 0;
  const wrapped: LaggingStores = {
    ...stores,
    lag,
    manifests: {
      get: async (key) => {
        if (key === LIVE && remaining > 0) {
          remaining--;
          return stale;
        }
        return stores.manifests.get(key);
      },
      put: async (key, value) => {
        if (key === LIVE) {
          stale = await stores.manifests.get(LIVE);
          remaining = wrapped.lag;
        }
        await stores.manifests.put(key, value);
      },
      list: (prefix) => stores.manifests.list(prefix),
    },
  };
  return wrapped;
}
