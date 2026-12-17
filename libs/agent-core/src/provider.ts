/** One turn of the conversation. Only plain text: the history is held by the visitor's browser. */
export interface AgentMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** Tokens one answer used, by how they're priced. */
export interface Usage {
  /** Input tokens read at the full price. */
  inputTokens: number;
  outputTokens: number;
  /** Input tokens read from the prompt cache. */
  cacheReadTokens: number;
  /** Input tokens written to the prompt cache. */
  cacheWriteTokens: number;
}

export type ProviderEvent =
  | { type: 'text'; text: string }
  | { type: 'usage'; usage: Usage }
  /** The provider declined to answer (Claude's `refusal` stop reason). The caller replaces the answer with the standard decline. */
  | { type: 'refusal' };

export interface ProviderRequest {
  system: string;
  messages: AgentMessage[];
  maxTokens: number;
  signal?: AbortSignal;
}

/** A model behind one call shape. `stream` yields text as it arrives, then one `usage` event. */
export interface AgentProvider {
  readonly name: 'anthropic' | 'workers-ai' | 'fake';
  readonly model: string;
  stream(request: ProviderRequest): AsyncIterable<ProviderEvent>;
}

/** US dollars per million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/**
 * Prices the daily budget charges, per model. Claude Haiku 5.5: $0.10 / $0.50 for prompts up to 100K tokens,
 * cache reads at a tenth of input and 5-minute cache writes at 1.25 times. Workers AI bills neurons; its
 * per-token equivalents for Gemma 4 26B are $0.10 / $0.30, with no prompt cache.
 */
export const PRICES: Record<string, ModelPrice> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  '@cf/google/gemma-4-26b-a4b-it': { input: 0.1, output: 0.3, cacheRead: 0.1, cacheWrite: 0.1 },
  fake: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

export function priceFor(model: string): ModelPrice {
  const price = PRICES[model];
  if (!price) throw new Error(`no price for model "${model}": add it to PRICES in agent-core`);
  return price;
}

/** Cost in micro-dollars (millionths of a dollar), rounded up, so budgets add up in integers. */
export function costMicroUsd(model: string, usage: Usage): number {
  const p = priceFor(model);
  // Price per million tokens in dollars is exactly micro-dollars per token.
  return Math.ceil(
    usage.inputTokens * p.input +
      usage.outputTokens * p.output +
      usage.cacheReadTokens * p.cacheRead +
      usage.cacheWriteTokens * p.cacheWrite,
  );
}

/**
 * The most one request can cost: every input token written to the cache at the dearest input rate, and
 * `maxTokens` of output. The budget reserves this before the call.
 */
export function worstCaseMicroUsd(model: string, inputTokens: number, maxTokens: number): number {
  const p = priceFor(model);
  return Math.ceil(inputTokens * Math.max(p.input, p.cacheWrite) + maxTokens * p.output);
}

/**
 * A safe over-estimate of a text's tokens before the call: one per three characters. Tokenizers average
 * nearer four for English, and Haiku 5.5's counts about 30% more than older ones, so this still errs high.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

export const emptyUsage = (): Usage => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});
