import { AGENT_CONFIG_KEY, parseAgentConfig } from '@befreeman/agent-core';
import type { AgentConfig } from '@befreeman/agent-core';
import { ReleaseError } from './errors';
import type { ManifestStore } from './stores';

export interface AgentConfigChange {
  enabled?: boolean;
  dailyBudgetUsd?: number;
}

/** Parse `--enabled` and `--daily-budget` values; undefined leaves that field as it is. */
export function parseAgentConfigFlags(
  enabled: string | undefined,
  dailyBudget: string | undefined,
): AgentConfigChange {
  const change: AgentConfigChange = {};
  if (enabled !== undefined) {
    if (enabled !== 'true' && enabled !== 'false')
      throw new ReleaseError(`--enabled must be true or false (got "${enabled}")`, 'invalid');
    change.enabled = enabled === 'true';
  }
  if (dailyBudget !== undefined) {
    const usd = Number(dailyBudget);
    if (!/^\d+(\.\d+)?$/.test(dailyBudget) || !Number.isFinite(usd) || usd > 100) {
      throw new ReleaseError(
        `--daily-budget must be a dollar amount from 0 to 100 (got "${dailyBudget}")`,
        'invalid',
      );
    }
    change.dailyBudgetUsd = usd;
  }
  return change;
}

/**
 * Read the agent's config from an environment's MANIFESTS namespace, apply `change`, and write it back. With no
 * change it only reads. The Worker picks a new value up within a minute.
 */
export async function updateAgentConfig(
  manifests: ManifestStore,
  change: AgentConfigChange,
): Promise<{ before: AgentConfig; after: AgentConfig }> {
  const before = parseAgentConfig(await manifests.get(AGENT_CONFIG_KEY));
  const after: AgentConfig = { ...before, ...change };
  if (change.enabled !== undefined || change.dailyBudgetUsd !== undefined)
    await manifests.put(AGENT_CONFIG_KEY, JSON.stringify(after));
  return { before, after };
}
