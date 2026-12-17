/** KV key, in each environment's MANIFESTS namespace, holding the agent's switch and daily ceiling. */
export const AGENT_CONFIG_KEY = 'agent:config';

export interface AgentConfig {
  enabled: boolean;
  dailyBudgetUsd: number;
}

export const DEFAULT_AGENT_CONFIG: AgentConfig = { enabled: true, dailyBudgetUsd: 0.25 };

/** Parse a stored value, falling back to the defaults field by field. A value that isn't JSON switches the agent off. */
export function parseAgentConfig(raw: string | null): AgentConfig {
  if (!raw) return { ...DEFAULT_AGENT_CONFIG };
  try {
    const v = JSON.parse(raw) as Partial<AgentConfig>;
    return {
      enabled: typeof v.enabled === 'boolean' ? v.enabled : DEFAULT_AGENT_CONFIG.enabled,
      dailyBudgetUsd:
        typeof v.dailyBudgetUsd === 'number' && v.dailyBudgetUsd >= 0
          ? v.dailyBudgetUsd
          : DEFAULT_AGENT_CONFIG.dailyBudgetUsd,
    };
  } catch {
    // Spending under unknown settings is worse than being off.
    return { enabled: false, dailyBudgetUsd: 0 };
  }
}
