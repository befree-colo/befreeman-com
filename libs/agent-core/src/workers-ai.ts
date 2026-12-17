import type { AgentProvider, ProviderEvent, ProviderRequest, Usage } from './provider';

export const WORKERS_AI_DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it';

/** The part of the Workers `AI` binding the provider uses. */
export interface AiBinding {
  run(model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
}

/** The request the provider sends: the same rules and corpus as a system message, then the conversation. */
export function workersAiInputs(request: ProviderRequest): Record<string, unknown> {
  return {
    messages: [
      { role: 'system', content: request.system },
      ...request.messages.map((m) => ({ role: m.role, content: m.content })),
    ],
    max_tokens: request.maxTokens,
    stream: true,
  };
}

interface Chunk {
  response?: string;
  choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** Server-sent `data:` lines from a byte stream, without the `[DONE]` sentinel. */
async function* sseData(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line.startsWith('data:')) {
        const data = line.slice(5).trim();
        if (data && data !== '[DONE]') yield data;
      }
      newline = buffer.indexOf('\n');
    }
    if (done) break;
  }
  const last = buffer.trim();
  if (last.startsWith('data:') && last.slice(5).trim() !== '[DONE]') yield last.slice(5).trim();
}

/**
 * Workers AI through the `AI` binding, default Gemma 4 26B. It has no prompt cache, so the whole corpus is
 * billed on every question; usage counts it all as uncached input. Chunks come either in Workers AI's own
 * shape (`response`) or the OpenAI-compatible one (`choices[].delta.content`); both are read.
 */
export function createWorkersAiProvider(options: { ai: AiBinding; model?: string }): AgentProvider {
  const model = options.model ?? WORKERS_AI_DEFAULT_MODEL;
  return {
    name: 'workers-ai',
    model,
    async *stream(request): AsyncIterable<ProviderEvent> {
      const result = await options.ai.run(
        model,
        workersAiInputs(request),
        request.signal ? { signal: request.signal } : undefined,
      );
      if (!(result instanceof ReadableStream)) throw new Error('Workers AI did not return a stream');
      const usage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
      let chars = 0;
      for await (const data of sseData(result as ReadableStream<Uint8Array>)) {
        let chunk: Chunk;
        try {
          chunk = JSON.parse(data) as Chunk;
        } catch {
          continue;
        }
        const text = chunk.response ?? chunk.choices?.[0]?.delta?.content ?? '';
        if (text) {
          chars += text.length;
          yield { type: 'text', text };
        }
        if (chunk.usage) {
          usage.inputTokens = chunk.usage.prompt_tokens ?? usage.inputTokens;
          usage.outputTokens = chunk.usage.completion_tokens ?? usage.outputTokens;
        }
      }
      // Without reported usage, charge an over-estimate rather than nothing.
      if (!usage.inputTokens)
        usage.inputTokens = Math.ceil(
          (request.system.length + request.messages.reduce((n, m) => n + m.content.length, 0)) / 3,
        );
      if (!usage.outputTokens) usage.outputTokens = Math.ceil(chars / 3);
      yield { type: 'usage', usage };
    },
  };
}
