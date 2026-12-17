import { act } from 'react';
import { vi } from 'vitest';
import { buildBundle } from '@befreeman/content/node';
import type { CareerContentBundle } from '@befreeman/content';
import type { ViewName } from '@befreeman/mfe-contract';
import { mountInShadow } from '@befreeman/mfe-contract/testing';
import type { MountedRemote } from '@befreeman/mfe-contract/testing';
import { mount } from '../src/mount';

declare const __CONTENT_DIR__: string;

let cached: CareerContentBundle | null = null;
export async function content(): Promise<CareerContentBundle> {
  cached ??= await buildBundle(__CONTENT_DIR__);
  return cached;
}

export async function mountAt(
  path = '/timeline',
  opts: { view?: ViewName; activated?: boolean } = {},
): Promise<MountedRemote<CareerContentBundle>> {
  const c = await content();
  let m!: MountedRemote<CareerContentBundle>;
  await act(async () => {
    m = await mountInShadow(mount, {
      route: { path },
      view: opts.view ?? 'panel',
      ...(opts.activated ? { activated: true } : {}),
      content: c,
      theme: 'light',
      meta: { name: 'agent', version: 'test', framework: 'react' },
    });
  });
  return m;
}

export const run = (fn: () => unknown) => act(async () => void (await fn()));
export const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** An SSE body for `/api/agent/chat`. */
export function sseBody(events: [string, unknown][]): string {
  return events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('');
}

export interface FakeApi {
  status: { state: 'available' | 'resting' | 'off'; until?: string; turnstileSiteKey: string | null };
  /** The next chat responses, in order; each is an SSE body or an error. */
  chats: ({ sse: string } | { status: number; error: Record<string, unknown> })[];
  requests: { path: string; body: unknown }[];
  sessions: number;
}

/** Stub `fetch` for the agent API, and Turnstile, which passes at once. */
export function fakeApi(): FakeApi {
  const api: FakeApi = {
    status: { state: 'available', turnstileSiteKey: 'site-key' },
    chats: [],
    requests: [],
    sessions: 0,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
      api.requests.push({ path, body });
      if (path === '/api/agent/status') return Response.json(api.status);
      if (path === '/api/agent/session') {
        api.sessions++;
        return Response.json({
          token: `token-${api.sessions}`,
          expiresAt: new Date(Date.now() + 7_200_000).toISOString(),
        });
      }
      if (path === '/api/agent/chat') {
        const next = api.chats.shift() ?? {
          sse: sseBody([
            ['delta', { text: 'ok' }],
            ['done', { outcome: 'answered' }],
          ]),
        };
        if ('sse' in next)
          return new Response(next.sse, { headers: { 'content-type': 'text/event-stream' } });
        return Response.json(next.error, { status: next.status });
      }
      return new Response('not found', { status: 404 });
    }),
  );
  window.turnstile = {
    render: (_el, options) => {
      queueMicrotask(() => options.callback('turnstile-token'));
      return 'widget';
    },
    remove: () => undefined,
  };
  return api;
}

/** Let fetches, streams and React settle. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
