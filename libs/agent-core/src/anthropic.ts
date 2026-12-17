import Anthropic from '@anthropic-ai/sdk';
import type { AgentProvider, ProviderEvent, ProviderRequest } from './provider';

export const ANTHROPIC_DEFAULT_MODEL = 'claude-haiku-5-5';

type StreamParams = Anthropic.MessageStreamParams;
type StreamEvent = Anthropic.MessageStreamEvent;

/** The part of the SDK client the provider uses, so tests can stub it. */
export interface MessagesStreamer {
  messages: {
    stream(
      params: StreamParams,
      options?: { signal?: AbortSignal },
    ): AsyncIterable<StreamEvent> & { finalMessage(): Promise<Anthropic.Message> };
  };
}

export interface AnthropicProviderOptions {
  /** An API key, or a client (tests pass a stub). */
  apiKey?: string;
  client?: MessagesStreamer;
  model?: string;
}

/** The request the provider sends: exported so tests can check its shape without a network. */
export function anthropicParams(model: string, request: ProviderRequest): StreamParams {
  return {
    model,
    max_tokens: request.maxTokens,
    // Short, grounded answers: thinking stays adaptive (the default) at low effort.
    output_config: { effort: 'low' },
    // The rules and the corpus are the same for every question about one content version, so they are cached.
    system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
    messages: request.messages.map((m) => ({ role: m.role, content: m.content })),
  };
}

/**
 * Claude through `@anthropic-ai/sdk`, default Claude Haiku 5.5. Streams text deltas, then the usage from the
 * final message. Haiku 5.5 has no server-side refusal fallback: a `refusal` stop reason becomes a `refusal`
 * event, which the caller turns into the standard decline.
 */
export function createAnthropicProvider(options: AnthropicProviderOptions): AgentProvider {
  const model = options.model ?? ANTHROPIC_DEFAULT_MODEL;
  const client: MessagesStreamer =
    options.client ?? new Anthropic({ apiKey: options.apiKey ?? null, maxRetries: 1 });
  return {
    name: 'anthropic',
    model,
    async *stream(request): AsyncIterable<ProviderEvent> {
      const stream = client.messages.stream(
        anthropicParams(model, request),
        request.signal ? { signal: request.signal } : undefined,
      );
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta')
          yield { type: 'text', text: event.delta.text };
      }
      const message = await stream.finalMessage();
      if (message.stop_reason === 'refusal') yield { type: 'refusal' };
      const u = message.usage;
      yield {
        type: 'usage',
        usage: {
          inputTokens: u.input_tokens ?? 0,
          outputTokens: u.output_tokens ?? 0,
          cacheReadTokens: u.cache_read_input_tokens ?? 0,
          cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
        },
      };
    },
  };
}
