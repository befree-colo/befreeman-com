import type { AgentProvider, ProviderEvent, ProviderRequest, Usage } from './provider';

/** What the fake provider answers: the deltas to stream, and optionally usage, a refusal or a failure. */
export interface FakeAnswer {
  deltas: string[];
  usage?: Usage;
  refusal?: boolean;
  /** Throw this after streaming the deltas, as a provider that drops the connection would. */
  fail?: Error;
}

export type FakeScript = (request: ProviderRequest) => FakeAnswer;

/** Usage the fake reports: the system prompt read from the cache after the first call, as a warm cache would. */
function defaultUsage(request: ProviderRequest, deltas: string[], warm: boolean): Usage {
  const system = Math.ceil(request.system.length / 4);
  const history = Math.ceil(request.messages.reduce((n, m) => n + m.content.length, 0) / 4);
  const output = Math.ceil(deltas.join('').length / 4);
  return {
    inputTokens: history,
    outputTokens: output,
    cacheReadTokens: warm ? system : 0,
    cacheWriteTokens: warm ? 0 : system,
  };
}

/**
 * Scripted answers for unit tests and the local compose server. No network, no cost; `model` is `fake`, which
 * the price table knows, so the budget works the same way as with a real model.
 */
export function createFakeProvider(script: FakeScript): AgentProvider {
  let warm = false;
  return {
    name: 'fake',
    model: 'fake',
    async *stream(request): AsyncIterable<ProviderEvent> {
      const answer = script(request);
      for (const text of answer.deltas) {
        if (request.signal?.aborted) throw new Error('aborted');
        yield { type: 'text', text };
      }
      if (answer.fail) throw answer.fail;
      if (answer.refusal) yield { type: 'refusal' };
      yield { type: 'usage', usage: answer.usage ?? defaultUsage(request, answer.deltas, warm) };
      warm = true;
    },
  };
}
