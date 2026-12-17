import { Miniflare } from 'miniflare';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseAgentConfigFlags, updateAgentConfig } from './agent-config';
import { miniflareStores } from './stores';
import type { Stores } from './stores';

let stores: Stores;
beforeEach(async () => {
  stores = await miniflareStores(
    new Miniflare({
      modules: true,
      script: 'export default { fetch: () => new Response("") }',
      r2Buckets: ['ARTIFACTS'],
      kvNamespaces: ['MANIFESTS'],
    }),
  );
});
afterEach(async () => {
  await stores.close?.();
});

const stored = async () => JSON.parse((await stores.manifests.get('agent:config')) ?? 'null') as unknown;

describe('release agent-config', () => {
  it('writes the switch and the ceiling to agent:config', async () => {
    const off = await updateAgentConfig(stores.manifests, parseAgentConfigFlags('false', undefined));
    expect(off).toEqual({
      before: { enabled: true, dailyBudgetUsd: 0.25 },
      after: { enabled: false, dailyBudgetUsd: 0.25 },
    });
    expect(await stored()).toEqual({ enabled: false, dailyBudgetUsd: 0.25 });

    const on = await updateAgentConfig(stores.manifests, parseAgentConfigFlags('true', '0.5'));
    expect(on.after).toEqual({ enabled: true, dailyBudgetUsd: 0.5 });
    expect(await stored()).toEqual({ enabled: true, dailyBudgetUsd: 0.5 });
  });

  it('only reads when nothing changes', async () => {
    expect(await updateAgentConfig(stores.manifests, {})).toEqual({
      before: { enabled: true, dailyBudgetUsd: 0.25 },
      after: { enabled: true, dailyBudgetUsd: 0.25 },
    });
    expect(await stored()).toBeNull();
  });

  it('refuses bad values', () => {
    expect(() => parseAgentConfigFlags('yes', undefined)).toThrow(/--enabled must be true or false/);
    expect(() => parseAgentConfigFlags(undefined, '-1')).toThrow(/--daily-budget/);
    expect(() => parseAgentConfigFlags(undefined, '1e9')).toThrow(/--daily-budget/);
    expect(() => parseAgentConfigFlags(undefined, '500')).toThrow(/--daily-budget/);
    expect(parseAgentConfigFlags(undefined, '0')).toEqual({ dailyBudgetUsd: 0 });
  });
});
