import { Miniflare } from 'miniflare';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { laggingManifests } from './lagging';
import { LIVE } from './release';
import { miniflareStores } from './stores';
import type { Stores } from './stores';

let stores: Stores;
beforeEach(async () => {
  stores = await miniflareStores(
    new Miniflare({
      modules: true,
      script: 'export default { fetch: () => new Response("") }',
      kvNamespaces: ['MANIFESTS'],
      r2Buckets: ['ARTIFACTS'],
    }),
  );
});
afterEach(async () => {
  await stores.close?.();
});

describe('laggingManifests', () => {
  it('returns the replaced manifest for `lag` reads after each write, then the new one', async () => {
    const lagging = laggingManifests(stores, 2);
    await lagging.manifests.put(LIVE, 'one');
    expect(await lagging.manifests.get(LIVE)).toBeNull();
    expect(await lagging.manifests.get(LIVE)).toBeNull();
    expect(await lagging.manifests.get(LIVE)).toBe('one');
    await lagging.manifests.put(LIVE, 'two');
    expect(await lagging.manifests.get(LIVE)).toBe('one');
    expect(await lagging.manifests.get(LIVE)).toBe('one');
    expect(await lagging.manifests.get(LIVE)).toBe('two');
  });

  it('only lags the live manifest, and the lag can change mid-test', async () => {
    const lagging = laggingManifests(stores, 1);
    await lagging.manifests.put('deploy:commit', 'abc');
    expect(await lagging.manifests.get('deploy:commit')).toBe('abc');
    lagging.lag = 0;
    await lagging.manifests.put(LIVE, 'one');
    expect(await lagging.manifests.get(LIVE)).toBe('one');
  });
});
