import { AGENT_CONFIG_KEY, parseAgentConfig } from '@befreeman/agent-core';
import type { AgentConfig } from '@befreeman/agent-core';
import type { Env } from '../env';

export { AGENT_CONFIG_KEY, DEFAULT_AGENT_CONFIG, parseAgentConfig } from '@befreeman/agent-core';
export type { AgentConfig } from '@befreeman/agent-core';

const CACHE_MS = 60_000;
let cached: { at: number; config: AgentConfig } | null = null;

/** The agent config, read at most once a minute per isolate, so the kill switch takes effect within a minute. */
export async function readAgentConfig(env: Env, now = Date.now()): Promise<AgentConfig> {
  if (cached && now - cached.at < CACHE_MS) return cached.config;
  const config = parseAgentConfig(await env.MANIFESTS.get(AGENT_CONFIG_KEY));
  cached = { at: now, config };
  return config;
}

/** Tests: forget the cached config. */
export function resetAgentConfigCache(): void {
  cached = null;
}
