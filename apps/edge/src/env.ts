import type { AgentBudget, AgentSession } from './agent/objects';

/** The part of a Workers rate-limiting binding the agent uses. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  ASSETS: Fetcher;
  ARTIFACTS: R2Bucket;
  MANIFESTS: KVNamespace;
  /** HMAC secret for signed preview overrides (wrangler secret). */
  PREVIEW_SECRET?: string;
  /** The production host (wrangler var). Any other host is served with `X-Robots-Tag: noindex`. */
  CANONICAL_HOST?: string;

  // Career agent (openspec career-agent). See docs/operations.md -> Career agent.
  /** Transcripts, `transcripts/<date>/<sid>/<n>.json`, deleted after 30 days by the bucket's lifecycle rule. */
  AGENT_LOGS?: R2Bucket;
  /** Questions per IP per minute. */
  AGENT_CHAT_LIMIT?: RateLimiter;
  /** Sessions (human checks) per IP per minute. */
  AGENT_SESSION_LIMIT?: RateLimiter;
  AGENT_SESSION?: DurableObjectNamespace<AgentSession>;
  AGENT_BUDGET?: DurableObjectNamespace<AgentBudget>;
  /** Workers AI, for the `workers-ai` provider. */
  AI?: {
    run(model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
  };
  /** `anthropic` (default), `workers-ai` or `fake` (wrangler var). */
  AGENT_PROVIDER?: string;
  /** Overrides the provider's default model (wrangler var). */
  AGENT_MODEL?: string;
  /** Public Turnstile site key the panel renders the widget with (wrangler var). */
  TURNSTILE_SITE_KEY?: string;
  /** Secrets (wrangler secret put). */
  ANTHROPIC_API_KEY?: string;
  TURNSTILE_SECRET?: string;
  AGENT_SESSION_SECRET?: string;
  /** Staging only: lets the red-team run start a session without Turnstile. Never set in production. */
  AGENT_EVAL_SECRET?: string;
}

export const DEFAULT_CANONICAL_HOST = 'befreeman.com';

export const LIVE_MANIFEST_KEY = 'manifest:live';
export const HISTORY_PREFIX = 'manifest:history:';
