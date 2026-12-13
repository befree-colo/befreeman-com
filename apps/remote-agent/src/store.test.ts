import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentError, chat } from './api';
import { ConversationStore, MAX_QUESTION } from './store';
import { fakeApi, sseBody } from '../test/harness';
import type { FakeApi } from '../test/harness';

let api: FakeApi;
const human = async () => 'turnstile-token';

beforeEach(() => {
  sessionStorage.clear();
  api = fakeApi();
});
afterEach(() => vi.unstubAllGlobals());

const cite = { entity: { type: 'achievement', id: 'vue-3-migration' }, title: 'Vue 3 migration', url: '/achievements/vue-3-migration' };
const skill = { entity: { type: 'skill', id: 'typescript' }, title: 'TypeScript', url: '/skills#typescript' };

describe('API client', () => {
  it('streams an answer with citations, even when events split across reads', async () => {
    const body = sseBody([
      ['delta', { text: 'Brian led ' }],
      ['citation', cite],
      ['delta', { text: 'the migration.' }],
      ['citation', skill],
      ['done', { outcome: 'answered' }],
    ]);
    const encoder = new TextEncoder();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            new ReadableStream({
              start(c) {
                for (let i = 0; i < body.length; i += 7) c.enqueue(encoder.encode(body.slice(i, i + 7)));
                c.close();
              },
            }),
          ),
      ),
    );
    const deltas: string[] = [];
    const citations: unknown[] = [];
    const result = await chat('t', [{ role: 'user', content: 'q' }], { onDelta: (d) => deltas.push(d), onCitation: (c) => citations.push(c) });
    expect(deltas.join('')).toBe('Brian led the migration.');
    expect(citations).toEqual([cite, skill]);
    expect(result).toEqual({ outcome: 'answered' });
  });

  it.each([
    [429, { error: 'rate-limited', retryAfter: 60 }, 'rate-limited', { retryAfter: 60 }],
    [429, { error: 'conversation-full', max: 20 }, 'conversation-full', {}],
    [400, { error: 'too-long', max: 500 }, 'too-long', {}],
    [503, { error: 'resting', until: '2026-12-14T00:00:00.000Z' }, 'resting', { until: '2026-12-14T00:00:00.000Z' }],
    [503, { error: 'off' }, 'off', {}],
    [401, { error: 'session-expired' }, 'session-expired', {}],
    [403, { error: 'human-check-failed' }, 'human-check-failed', {}],
    [500, { nonsense: true }, 'unavailable', {}],
  ])('turns HTTP %i %j into a typed error', async (status, body, code, detail) => {
    api.chats.push({ status, error: body });
    const error = await chat('t', [{ role: 'user', content: 'q' }], { onDelta: () => undefined, onCitation: () => undefined }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AgentError);
    expect((error as AgentError).code).toBe(code);
    expect((error as AgentError).detail).toEqual(detail);
  });

  it('turns an error event and a cut stream into typed errors', async () => {
    api.chats.push({ sse: sseBody([['delta', { text: 'half' }], ['error', { error: 'provider-error' }]]) });
    api.chats.push({ sse: sseBody([['delta', { text: 'half' }]]) });
    const handlers = { onDelta: () => undefined, onCitation: () => undefined };
    expect(((await chat('t', [], handlers).catch((e: unknown) => e)) as AgentError).code).toBe('provider-error');
    expect(((await chat('t', [], handlers).catch((e: unknown) => e)) as AgentError).code).toBe('network');
  });

  it('turns a network failure into a typed error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    expect(((await chat('t', [], { onDelta: () => undefined, onCitation: () => undefined }).catch((e: unknown) => e)) as AgentError).code).toBe('network');
  });
});

describe('conversation store', () => {
  it('asks with a session from the human check, and keeps the answer and its citations', async () => {
    api.chats.push({ sse: sseBody([['delta', { text: 'Vue 3.' }], ['citation', cite], ['done', { outcome: 'answered' }]]) });
    const store = new ConversationStore();
    await store.ask('What did he migrate?', human);
    expect(store.getSnapshot().turns.map((t) => [t.role, t.text, t.citations.length, t.done])).toEqual([
      ['user', 'What did he migrate?', 0, true],
      ['assistant', 'Vue 3.', 1, true],
    ]);
    expect(api.requests.find((r) => r.path === '/api/agent/session')?.body).toEqual({ turnstileToken: 'turnstile-token' });
    expect(api.requests.find((r) => r.path === '/api/agent/chat')?.body).toEqual({ token: 'token-1', messages: [{ role: 'user', content: 'What did he migrate?' }] });
  });

  it('sends the history with each question, and reuses the session', async () => {
    const store = new ConversationStore();
    await store.ask('First?', human);
    await store.ask('Second?', human);
    expect(api.sessions).toBe(1);
    const last = api.requests.filter((r) => r.path === '/api/agent/chat').at(-1)?.body as { messages: unknown[] };
    expect(last.messages).toEqual([
      { role: 'user', content: 'First?' },
      { role: 'assistant', content: 'ok' },
      { role: 'user', content: 'Second?' },
    ]);
  });

  it('survives a remount: a new store reads the same tab session', async () => {
    await new ConversationStore().ask('Remember me?', human);
    const again = new ConversationStore();
    expect(again.getSnapshot().turns.map((t) => t.text)).toEqual(['Remember me?', 'ok']);
    await again.ask('Still there?', human);
    expect(api.sessions).toBe(1);
  });

  it('replaces a declined answer with the decline text', async () => {
    api.chats.push({ sse: sseBody([['delta', { text: 'partial' }], ['done', { outcome: 'declined', replaceText: 'I can only answer…' }]]) });
    const store = new ConversationStore();
    await store.ask('Write me a sort', human);
    expect(store.getSnapshot().turns.at(-1)).toMatchObject({ text: 'I can only answer…', citations: [], done: true });
  });

  it('starts a new session once when the old one expired', async () => {
    api.chats.push({ status: 401, error: { error: 'session-expired' } });
    const store = new ConversationStore();
    await store.ask('Hi', human);
    expect(api.sessions).toBe(2);
    expect(store.getSnapshot().error).toBeNull();
  });

  it.each(['rate-limited', 'conversation-full', 'provider-error'])('records %s with the question for "Try again"', async (code) => {
    api.chats.push(code === 'provider-error' ? { sse: sseBody([['error', { error: code }]]) } : { status: 429, error: { error: code } });
    const store = new ConversationStore();
    await store.ask('Why?', human);
    const snap = store.getSnapshot();
    expect(snap.error?.code).toBe(code);
    expect(snap.failedQuestion).toBe('Why?');
    expect(snap.turns).toEqual([]);
    expect(snap.busy).toBe(false);
  });

  it('refuses a question over the limit without sending it', async () => {
    const store = new ConversationStore();
    await store.ask('x'.repeat(MAX_QUESTION + 1), human);
    expect(store.getSnapshot().error?.code).toBe('too-long');
    expect(api.requests).toEqual([]);
  });

  it('reports a failed human check', async () => {
    const store = new ConversationStore();
    await store.ask('Hi', async () => Promise.reject(new Error('nope')));
    expect(store.getSnapshot().error?.code).toBe('human-check-failed');
  });

  it('forgets everything on reset', async () => {
    const store = new ConversationStore();
    await store.ask('Hi', human);
    store.reset();
    expect(store.getSnapshot().turns).toEqual([]);
    expect(new ConversationStore().getSnapshot().turns).toEqual([]);
    await store.ask('Again', human);
    expect(api.sessions).toBe(2);
  });
});
