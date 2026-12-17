import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { anthropicParams, createAnthropicProvider } from './anthropic';
import type { MessagesStreamer } from './anthropic';
import { createFakeProvider } from './fake';
import { costMicroUsd, estimateTokens, priceFor, worstCaseMicroUsd } from './provider';
import type { ProviderEvent, ProviderRequest } from './provider';
import { createWorkersAiProvider, workersAiInputs } from './workers-ai';

const request: ProviderRequest = {
  system: 'RULES\n<content>…</content>',
  messages: [
    { role: 'user', content: 'What did he migrate?' },
    { role: 'assistant', content: 'Vue 2 to Vue 3.' },
    { role: 'user', content: 'How long did it take?' },
  ],
  maxTokens: 2000,
};

async function collect(events: AsyncIterable<ProviderEvent>): Promise<ProviderEvent[]> {
  const out: ProviderEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

describe('prices', () => {
  it('cost a Haiku 5.5 usage record', () => {
    // 2,000 uncached + 9,000 cache reads + 300 output: 2000×0.10 + 9000×0.01 + 300×0.50 = 440 micro-dollars.
    expect(
      costMicroUsd('claude-haiku-5-5', {
        inputTokens: 2000,
        cacheReadTokens: 9000,
        cacheWriteTokens: 0,
        outputTokens: 300,
      }),
    ).toBe(440);
    // A cold cache: 10,000 written at 0.125 = 1,250, plus 300 output = 150.
    expect(
      costMicroUsd('claude-haiku-5-5', {
        inputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 10000,
        outputTokens: 300,
      }),
    ).toBe(1400);
  });

  it('cost a Gemma 4 usage record', () => {
    // 11,000 input × 0.10 + 300 output × 0.30 = 1,190 micro-dollars.
    expect(
      costMicroUsd('@cf/google/gemma-4-26b-a4b-it', {
        inputTokens: 11000,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 300,
      }),
    ).toBe(1190);
  });

  it('reserve the worst case: every input token at the dearest input rate, and all of max_tokens', () => {
    expect(worstCaseMicroUsd('claude-haiku-5-5', 12000, 2000)).toBe(12000 * 0.125 + 2000 * 0.5);
    expect(estimateTokens('abcdefg')).toBe(3);
  });

  it('refuse an unknown model', () => {
    expect(() => priceFor('gpt-x')).toThrow(/no price for model "gpt-x"/);
  });
});

describe('fake provider', () => {
  it('streams its script, then usage, with a warm cache after the first call', async () => {
    const fake = createFakeProvider(() => ({ deltas: ['Hello ', 'there.'] }));
    const first = await collect(fake.stream(request));
    expect(first.filter((e) => e.type === 'text').map((e) => (e as { text: string }).text)).toEqual([
      'Hello ',
      'there.',
    ]);
    const usage = first.at(-1);
    expect(usage).toMatchObject({ type: 'usage', usage: { cacheReadTokens: 0 } });
    const second = await collect(fake.stream(request));
    expect((second.at(-1) as { usage: { cacheReadTokens: number } }).usage.cacheReadTokens).toBeGreaterThan(
      0,
    );
  });

  it('can refuse or fail', async () => {
    expect(
      await collect(createFakeProvider(() => ({ deltas: [], refusal: true })).stream(request)),
    ).toContainEqual({ type: 'refusal' });
    await expect(
      collect(createFakeProvider(() => ({ deltas: ['x'], fail: new Error('dropped') })).stream(request)),
    ).rejects.toThrow('dropped');
  });
});

/** A stub SDK client that streams `texts` and finishes with `stop`. */
function stubClient(texts: string[], stop: Anthropic.StopReason = 'end_turn') {
  const calls: { params: Anthropic.MessageStreamParams; options: unknown }[] = [];
  const client: MessagesStreamer = {
    messages: {
      stream(params, options) {
        calls.push({ params, options });
        const events: Anthropic.MessageStreamEvent[] = [
          {
            type: 'content_block_start',
            index: 0,
            content_block: { type: 'thinking', thinking: '', signature: '' },
          } as unknown as Anthropic.MessageStreamEvent,
          {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'thinking_delta', thinking: 'hidden' },
          } as unknown as Anthropic.MessageStreamEvent,
          ...texts.map(
            (text) =>
              ({
                type: 'content_block_delta',
                index: 1,
                delta: { type: 'text_delta', text },
              }) as unknown as Anthropic.MessageStreamEvent,
          ),
        ];
        return {
          async *[Symbol.asyncIterator]() {
            yield* events;
          },
          finalMessage: async () =>
            ({
              stop_reason: stop,
              usage: {
                input_tokens: 120,
                output_tokens: 80,
                cache_read_input_tokens: 9000,
                cache_creation_input_tokens: null,
              },
            }) as unknown as Anthropic.Message,
        };
      },
    },
  };
  return { client, calls };
}

describe('anthropic provider', () => {
  it('sends Haiku 5.5 at low effort, max_tokens 2000, with the system block cached', async () => {
    const { client, calls } = stubClient(['Hi']);
    const provider = createAnthropicProvider({ client });
    expect(provider.model).toBe('claude-haiku-5-5');
    await collect(provider.stream(request));
    expect(calls[0]!.params).toEqual({
      model: 'claude-haiku-5-5',
      max_tokens: 2000,
      output_config: { effort: 'low' },
      system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
      messages: request.messages,
    });
    // No sampling parameters and no prefill: Haiku 5.5 rejects both.
    const params = anthropicParams('claude-haiku-5-5', request) as unknown as Record<string, unknown>;
    expect(params['temperature']).toBeUndefined();
    expect(request.messages.at(-1)!.role).toBe('user');
  });

  it('streams text only, then maps usage', async () => {
    const { client } = stubClient(['Vue ', '3.']);
    const events = await collect(createAnthropicProvider({ client }).stream(request));
    expect(events).toEqual([
      { type: 'text', text: 'Vue ' },
      { type: 'text', text: '3.' },
      {
        type: 'usage',
        usage: { inputTokens: 120, outputTokens: 80, cacheReadTokens: 9000, cacheWriteTokens: 0 },
      },
    ]);
  });

  it('maps a refusal stop reason to a refusal event', async () => {
    const { client } = stubClient([], 'refusal');
    const events = await collect(createAnthropicProvider({ client }).stream(request));
    expect(events.map((e) => e.type)).toEqual(['refusal', 'usage']);
  });

  it('passes the abort signal through', async () => {
    const { client, calls } = stubClient(['x']);
    const signal = new AbortController().signal;
    await collect(createAnthropicProvider({ client }).stream({ ...request, signal }));
    expect(calls[0]!.options).toEqual({ signal });
  });
});

/** A stub AI binding that returns an SSE stream of `lines`. */
function stubAi(lines: string[]) {
  const run = vi.fn(async () => {
    const encoder = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      start(controller) {
        // Split mid-line to exercise buffering.
        const body = lines.join('');
        controller.enqueue(encoder.encode(body.slice(0, 7)));
        controller.enqueue(encoder.encode(body.slice(7)));
        controller.close();
      },
    });
  });
  return { ai: { run }, run };
}

describe('workers-ai provider', () => {
  it('sends Gemma 4 the same prompt as a system message, streaming', async () => {
    const { ai, run } = stubAi(['data: [DONE]\n\n']);
    const provider = createWorkersAiProvider({ ai });
    expect(provider.model).toBe('@cf/google/gemma-4-26b-a4b-it');
    await collect(provider.stream(request));
    expect(run).toHaveBeenCalledWith('@cf/google/gemma-4-26b-a4b-it', workersAiInputs(request), undefined);
    expect(workersAiInputs(request)).toEqual({
      messages: [{ role: 'system', content: request.system }, ...request.messages],
      max_tokens: 2000,
      stream: true,
    });
  });

  it('maps both chunk shapes to text, and the reported usage', async () => {
    const { ai } = stubAi([
      'data: {"response":"Vue "}\n\n',
      'data: {"choices":[{"delta":{"content":"3."}}]}\n\n',
      'data: {"response":"","usage":{"prompt_tokens":11000,"completion_tokens":40}}\n\n',
      'data: [DONE]\n\n',
    ]);
    const events = await collect(createWorkersAiProvider({ ai }).stream(request));
    expect(events).toEqual([
      { type: 'text', text: 'Vue ' },
      { type: 'text', text: '3.' },
      {
        type: 'usage',
        usage: { inputTokens: 11000, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ]);
  });

  it('over-estimates usage when none is reported', async () => {
    const { ai } = stubAi(['data: {"response":"abc"}\n\n']);
    const events = await collect(createWorkersAiProvider({ ai }).stream(request));
    const usage = (events.at(-1) as { usage: { inputTokens: number; outputTokens: number } }).usage;
    expect(usage.inputTokens).toBeGreaterThan(0);
    expect(usage.outputTokens).toBe(1);
  });
});
