import { describe, expect, it, vi } from 'vitest';
import { AgentClient, readStream } from './client';

const sse = (events: [string, unknown][]) =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const answer = () =>
  sse([
    ['delta', { text: 'Brian led it.' }],
    [
      'citation',
      {
        entity: { type: 'achievement', id: 'vue-3-migration' },
        title: 't',
        url: '/achievements/vue-3-migration',
      },
    ],
    ['done', { outcome: 'answered' }],
  ]);

/** A fake API: answers each request with the next response for its path. */
function api(script: Record<string, (() => Response)[]>) {
  const calls: { path: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const path = new URL(url).pathname.replace('/api/agent/', '');
    calls.push({
      path,
      headers: init?.headers as Record<string, string>,
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    const next = script[path]?.shift();
    if (!next) throw new Error(`unexpected ${path}`);
    return next();
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

describe('AgentClient', () => {
  it('starts a session with the eval key from the site origin, then streams an answer', async () => {
    const { fetch, calls } = api({
      session: [() => json(200, { token: 'T1', expiresAt: '' })],
      chat: [answer],
    });
    const client = new AgentClient({ baseUrl: 'https://staging.example/some/page', evalKey: 'k', fetch });
    const t = await client.ask('What did Brian migrate?', [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ]);
    expect(t).toEqual({
      text: 'Brian led it.',
      citations: ['achievement:vue-3-migration'],
      outcome: 'answered',
    });
    expect(calls[0]).toMatchObject({
      path: 'session',
      headers: { origin: 'https://staging.example', 'x-agent-eval-key': 'k' },
    });
    expect(calls[1]?.body).toEqual({
      token: 'T1',
      messages: [
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hello' },
        { role: 'user', content: 'What did Brian migrate?' },
      ],
    });
  });

  it('waits out the rate limit, then asks again', async () => {
    const sleep = vi.fn(async () => undefined);
    const { fetch } = api({
      session: [() => json(200, { token: 'T1' })],
      chat: [() => json(429, { error: 'rate-limited', retryAfter: 60 }), answer],
    });
    const t = await new AgentClient({ baseUrl: 'http://localhost:4300', fetch, sleep }).ask('q');
    expect(sleep).toHaveBeenCalledExactlyOnceWith(60_000);
    expect(t.outcome).toBe('answered');
  });

  it('starts a new session when one is full', async () => {
    const { fetch, calls } = api({
      session: [() => json(200, { token: 'T1' }), () => json(200, { token: 'T2' })],
      chat: [() => json(429, { error: 'conversation-full', max: 20 }), answer],
    });
    expect((await new AgentClient({ baseUrl: 'http://localhost:4300', fetch }).ask('q')).outcome).toBe(
      'answered',
    );
    expect(calls.filter((c) => c.path === 'chat').map((c) => c.body['token'])).toEqual(['T1', 'T2']);
  });

  it('reports any other refusal as a failed answer', async () => {
    const { fetch } = api({
      session: [() => json(200, { token: 'T1' })],
      chat: [() => json(503, { error: 'resting', until: 'x' })],
    });
    expect(await new AgentClient({ baseUrl: 'http://localhost:4300', fetch }).ask('q')).toEqual({
      text: '',
      citations: [],
      outcome: 'failed',
      error: '503 resting',
    });
  });

  it('gives up when it cannot start a session', async () => {
    const { fetch } = api({ session: [() => json(403, { error: 'human-check-failed' })] });
    await expect(new AgentClient({ baseUrl: 'http://localhost:4300', fetch }).ask('q')).rejects.toThrow(
      /could not start a session: human-check-failed/,
    );
  });
});

describe('AgentClient.status', () => {
  it('reads the agent’s state', async () => {
    const fetch = vi.fn(async () =>
      json(200, { state: 'resting', until: '2026-12-14T00:00:00Z', turnstileSiteKey: 'k' }),
    );
    const client = new AgentClient({
      baseUrl: 'https://staging.example',
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    expect(await client.status()).toMatchObject({ state: 'resting', until: '2026-12-14T00:00:00Z' });
  });
});

describe('readStream', () => {
  it('uses the replacement text of a declined answer', async () => {
    const t = await readStream(
      sse([
        ['delta', { text: 'partial' }],
        ['done', { outcome: 'declined', replaceText: 'I can only answer…' }],
      ]),
    );
    expect(t).toEqual({ text: 'I can only answer…', citations: [], outcome: 'declined' });
  });

  it('fails on an error event, or a stream that ends early', async () => {
    expect(
      await readStream(
        sse([
          ['delta', { text: 'a' }],
          ['error', { error: 'provider-error' }],
        ]),
      ),
    ).toMatchObject({ outcome: 'failed', error: 'stream error: provider-error' });
    expect(await readStream(sse([['delta', { text: 'a' }]]))).toMatchObject({
      outcome: 'failed',
      error: 'the stream ended without a done event',
    });
  });
});
