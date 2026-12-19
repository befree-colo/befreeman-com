import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeploymentManifest } from '@befreeman/mfe-contract/manifest';
import worker from '../src/index';
import type { Env, RateLimiter } from '../src/env';
import { LIVE_MANIFEST_KEY } from '../src/env';
import {
  AGENT_CONFIG_KEY,
  parseAgentConfig,
  readAgentConfig,
  resetAgentConfigCache,
} from '../src/agent/config';
import { checkMessages, nextUtcMidnight, setFakeScript } from '../src/agent/handler';
import type { Transcript } from '../src/agent/handler';
import { signSession, verifySession } from '../src/agent/token';
import { SITEVERIFY_URL } from '../src/agent/turnstile';

const ORIGIN = 'https://befreeman.com';
const PASS_SECRET = '1x0000000000000000000000000000000AA';
const FAIL_SECRET = '2x0000000000000000000000000000000AA';

const live: DeploymentManifest = {
  v: 1,
  content: { version: 'c1', url: '/content/content.c1.json' },
  ui: { version: 'u1', entry: '/ui/u1/ui.js' },
  remotes: {},
};

/** A small bundle with one of each entity the citations test uses. */
const bundle = {
  version: 'c1',
  profile: {
    name: 'Brian Freeman',
    headline: 'Principal Engineer',
    valueStatement: 'Ships things.',
    location: 'Denver, CO',
    summaryHtml: '<p>Leads front-end platforms.</p>',
    education: [],
    certifications: [],
    links: [],
    contactToken: null,
  },
  roles: [
    {
      id: 'acme',
      title: 'Principal Engineer',
      company: 'Acme',
      start: '2020-01',
      end: null,
      summary: 'Platform lead.',
      responsibilities: ['Lead'],
      bodyHtml: '',
    },
  ],
  achievements: [
    {
      id: 'vue-3-migration',
      title: 'Vue 3 migration',
      role: 'acme',
      summary: 'Moved 40 apps to Vue 3.',
      impact: ['Faster'],
      skills: [],
      bodyHtml: '',
    },
  ],
  caseStudies: [],
  skills: [],
  skillCategories: [],
  patents: [
    {
      id: 'us-1',
      number: 'US1B2',
      title: 'A patent',
      issued: '2020-01-01',
      assignee: 'Acme',
      summary: 'An invention.',
    },
  ],
  placeholders: { total: 0, byType: {} },
};

let ctx: ExecutionContext;
let fetchSpy: ReturnType<typeof vi.spyOn>;
const allow: RateLimiter = { limit: async () => ({ success: true }) };
const deny: RateLimiter = { limit: async () => ({ success: false }) };

function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    ...(env as unknown as Env),
    ASSETS: {
      fetch: async () => new Response('page', { headers: { 'content-type': 'text/plain' } }),
    } as unknown as Fetcher,
    AGENT_CHAT_LIMIT: allow,
    AGENT_SESSION_LIMIT: allow,
    AGENT_EVAL_SECRET: undefined,
    ...overrides,
  };
}

const call = (path: string, init: RequestInit = {}, e: Env = testEnv()) =>
  worker.fetch(new Request(`${ORIGIN}${path}`, init), e, ctx);
const post = (path: string, body: unknown, headers: Record<string, string> = {}, e?: Env) =>
  call(
    path,
    {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    },
    e,
  );

/** A valid token for a fresh session. */
const token = (sid = crypto.randomUUID(), exp = Math.floor(Date.now() / 1000) + 3600) =>
  signSession({ sid, exp }, 'test-session-secret');
const ask = (t: string, question = 'What did Brian migrate?', e?: Env) =>
  post('/api/agent/chat', { token: t, messages: [{ role: 'user', content: question }] }, {}, e);

/** Parse a server-sent event stream into `[event, data]` pairs. */
async function events(res: Response): Promise<[string, Record<string, unknown>][]> {
  const text = await res.text();
  return text
    .split('\n\n')
    .filter(Boolean)
    .map((block) => {
      const event = /^event: (.+)$/m.exec(block)?.[1] ?? '';
      const data = JSON.parse(/^data: (.+)$/m.exec(block)?.[1] ?? 'null') as Record<string, unknown>;
      return [event, data];
    });
}

async function transcripts(): Promise<Transcript[]> {
  const list = await env.AGENT_LOGS!.list({ prefix: 'transcripts/' });
  return Promise.all(
    list.objects.map(async (o) => (await (await env.AGENT_LOGS!.get(o.key))!.json()) as Transcript),
  );
}

beforeEach(async () => {
  ctx = createExecutionContext();
  resetAgentConfigCache();
  await env.MANIFESTS.put(LIVE_MANIFEST_KEY, JSON.stringify(live));
  await env.MANIFESTS.delete(AGENT_CONFIG_KEY);
  await env.ARTIFACTS.put('content/content.c1.json', JSON.stringify(bundle));
  // Siteverify, as Cloudflare answers for its always-pass and always-fail test secrets.
  const realFetch = globalThis.fetch;
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== SITEVERIFY_URL) return realFetch(input, init);
    const form = init?.body as FormData;
    const success = form.get('secret') === PASS_SECRET && !!form.get('response');
    return Response.json({ success, 'error-codes': success ? [] : ['invalid-input-response'] });
  });
  setFakeScript(() => ({
    deltas: [
      'Brian led the ',
      'Vue 3 migration [[cite:achievement:vue-3',
      '-migration#1]] at Acme [[cite:role:acme#1]] ',
      'and invented one [[cite:made:up#9]].',
    ],
  }));
});

afterEach(async () => {
  await waitOnExecutionContext(ctx);
  fetchSpy.mockRestore();
  const list = await env.AGENT_LOGS!.list();
  await Promise.all(list.objects.map((o) => env.AGENT_LOGS!.delete(o.key)));
});

describe('agent routes: methods, origin and body', () => {
  it('status is GET or HEAD only', async () => {
    expect((await call('/api/agent/status')).status).toBe(200);
    expect((await call('/api/agent/status', { method: 'HEAD' })).status).toBe(200);
    const res = await post('/api/agent/status', {});
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET, HEAD');
  });

  it('session and chat are POST only', async () => {
    for (const path of ['/api/agent/session', '/api/agent/chat']) {
      const res = await call(path);
      expect(res.status, path).toBe(405);
      expect(res.headers.get('allow')).toBe('POST');
    }
  });

  it('refuses a POST from another origin, or with none', async () => {
    expect(
      await (
        await post('/api/agent/session', { turnstileToken: 'x' }, { origin: 'https://evil.example' })
      ).json(),
    ).toEqual({ error: 'forbidden-origin' });
    const none = await call('/api/agent/chat', {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json' },
    });
    expect(none.status).toBe(403);
  });

  it('refuses a body that is not JSON', async () => {
    const res = await call('/api/agent/chat', {
      method: 'POST',
      body: 'token=x',
      headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(res.status).toBe(415);
    expect((await post('/api/agent/chat', 'not an object')).status).toBe(400);
  });

  it('keeps other /api/* paths at 404, and other paths GET/HEAD only', async () => {
    expect((await call('/api/other')).status).toBe(404);
    expect((await call('/api/agent/other')).status).toBe(404);
    expect((await post('/api/other', {})).status).toBe(405);
    expect((await post('/', {})).status).toBe(405);
  });

  it('sends the security headers on agent responses', async () => {
    const res = await call('/api/agent/status');
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('status and config', () => {
  it('is available by default, with the Turnstile site key', async () => {
    expect(await (await call('/api/agent/status')).json()).toEqual({
      state: 'available',
      turnstileSiteKey: '1x00000000000000000000AA',
    });
  });

  it('is off when switched off', async () => {
    await env.MANIFESTS.put(AGENT_CONFIG_KEY, JSON.stringify({ enabled: false, dailyBudgetUsd: 0.25 }));
    expect(await (await call('/api/agent/status')).json()).toMatchObject({ state: 'off' });
    expect(await (await post('/api/agent/session', { turnstileToken: 'x' })).json()).toEqual({
      error: 'off',
    });
    expect(await (await ask(await token())).json()).toEqual({ error: 'off' });
  });

  it('is off without the session object, as chat would be', async () => {
    expect(
      await (await call('/api/agent/status', {}, testEnv({ AGENT_SESSION: undefined }))).json(),
    ).toMatchObject({ state: 'off' });
  });

  it('is off while Turnstile is not configured, since no visitor could pass the human check', async () => {
    for (const missing of [{ TURNSTILE_SITE_KEY: '' }, { TURNSTILE_SECRET: undefined }]) {
      expect(await (await call('/api/agent/status', {}, testEnv(missing))).json()).toMatchObject({
        state: 'off',
      });
    }
  });

  it('is resting until the next UTC midnight when the day can not afford another question', async () => {
    await env.MANIFESTS.put(AGENT_CONFIG_KEY, JSON.stringify({ enabled: true, dailyBudgetUsd: 0 }));
    expect(await (await call('/api/agent/status')).json()).toMatchObject({
      state: 'resting',
      until: nextUtcMidnight(),
    });
  });

  it('reads the config once a minute', async () => {
    const e = testEnv();
    expect((await readAgentConfig(e, 1_000)).enabled).toBe(true);
    await env.MANIFESTS.put(AGENT_CONFIG_KEY, JSON.stringify({ enabled: false }));
    expect((await readAgentConfig(e, 50_000)).enabled).toBe(true);
    expect((await readAgentConfig(e, 61_001)).enabled).toBe(false);
  });

  it('defaults missing fields, and switches off on a broken value', () => {
    expect(parseAgentConfig(null)).toEqual({ enabled: true, dailyBudgetUsd: 0.25 });
    expect(parseAgentConfig('{"dailyBudgetUsd":1}')).toEqual({ enabled: true, dailyBudgetUsd: 1 });
    expect(parseAgentConfig('{nope')).toEqual({ enabled: false, dailyBudgetUsd: 0 });
  });
});

describe('session', () => {
  it('issues a token after the always-pass Turnstile test secret verifies', async () => {
    const res = await post('/api/agent/session', { turnstileToken: 'XXXX.DUMMY.TOKEN' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string };
    const check = await verifySession(body.token, 'test-session-secret');
    expect(check.ok).toBe(true);
    if (check.ok) expect(check.claims.exp - Date.now() / 1000).toBeGreaterThan(7100);
  });

  it('refuses when the always-fail Turnstile test secret answers', async () => {
    const res = await post(
      '/api/agent/session',
      { turnstileToken: 'XXXX.DUMMY.TOKEN' },
      {},
      testEnv({ TURNSTILE_SECRET: FAIL_SECRET }),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'human-check-failed' });
  });

  it('refuses without a Turnstile token', async () => {
    expect((await post('/api/agent/session', {})).status).toBe(403);
  });

  it('accepts the eval key only where AGENT_EVAL_SECRET is set (staging)', async () => {
    const noSecret = await post('/api/agent/session', {}, { 'x-agent-eval-key': 'k' });
    expect(noSecret.status).toBe(403);
    const staging = testEnv({ AGENT_EVAL_SECRET: 'k' });
    expect((await post('/api/agent/session', {}, { 'x-agent-eval-key': 'k' }, staging)).status).toBe(200);
    expect((await post('/api/agent/session', {}, { 'x-agent-eval-key': 'wrong' }, staging)).status).toBe(403);
  });

  it('is rate limited per IP', async () => {
    const res = await post(
      '/api/agent/session',
      { turnstileToken: 'x' },
      {},
      testEnv({ AGENT_SESSION_LIMIT: deny }),
    );
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'rate-limited', retryAfter: 60 });
  });

  it('refuses an expired or tampered token', async () => {
    const expired = await token(crypto.randomUUID(), Math.floor(Date.now() / 1000) - 1);
    expect(await (await ask(expired)).json()).toEqual({ error: 'session-expired' });
    const good = await token();
    const [payload, sig] = good.split('.');
    const forged = `${btoa(JSON.stringify({ sid: 'other', exp: 9999999999 })).replace(/=+$/, '')}.${sig}`;
    expect(await (await ask(forged)).json()).toEqual({ error: 'invalid-session' });
    expect(await (await ask(`${payload}.${sig}x`)).json()).toEqual({ error: 'invalid-session' });
    expect(await (await ask('nonsense')).json()).toEqual({ error: 'invalid-session' });
    expect(
      await (await ask(await signSession({ sid: 's', exp: 9999999999 }, 'another-secret'))).json(),
    ).toEqual({ error: 'invalid-session' });
  });
});

describe('chat limits: refused before any provider call', () => {
  let calls: number;
  beforeEach(() => {
    calls = 0;
    setFakeScript(() => {
      calls++;
      return { deltas: ['x'] };
    });
  });

  it('6 questions a minute per IP', async () => {
    const res = await ask(await token(), 'Hi', testEnv({ AGENT_CHAT_LIMIT: deny }));
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(await res.json()).toEqual({ error: 'rate-limited', retryAfter: 60 });
    expect(calls).toBe(0);
  });

  it('20 questions per session', async () => {
    const t = await token();
    for (let i = 0; i < 20; i++) await (await ask(t, `Question ${i}`)).text();
    expect(calls).toBe(20);
    const res = await ask(t, 'One more');
    expect(await res.json()).toEqual({ error: 'conversation-full', max: 20 });
    expect(calls).toBe(20);
  });

  it('500 characters per question', async () => {
    const res = await ask(await token(), 'x'.repeat(501));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'too-long', max: 500 });
    expect(calls).toBe(0);
  });

  it('the daily budget', async () => {
    await env.MANIFESTS.put(AGENT_CONFIG_KEY, JSON.stringify({ enabled: true, dailyBudgetUsd: 0 }));
    const res = await ask(await token());
    expect(await res.json()).toEqual({ error: 'resting', until: nextUtcMidnight() });
    expect(calls).toBe(0);
  });

  it('keeps the last 10 turns, ending with the question', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: `m${i}`,
    }));
    many.push({ role: 'user', content: 'last' });
    const checked = checkMessages(many);
    expect(checked.ok && checked.messages.length).toBe(19);
    expect(checked.ok && checked.messages[0]!.role).toBe('user');
    expect(checked.ok && checked.messages.at(-1)!.content).toBe('last');
    expect(checkMessages([{ role: 'system', content: 'x' }])).toEqual({ ok: false, code: 'invalid-request' });
    expect(
      checkMessages([
        { role: 'user', content: 'q' },
        { role: 'assistant', content: 'a' },
      ]),
    ).toEqual({ ok: false, code: 'invalid-request' });
  });

  it('cuts a long earlier answer instead of refusing, and ignores what it drops', () => {
    const old = Array.from({ length: 40 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: 'x'.repeat(i % 2 ? 9000 : 900),
    }));
    const checked = checkMessages([...old, { role: 'user', content: 'Next?' }]);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(
      checked.messages.filter((m) => m.role === 'assistant').every((m) => m.content.length === 4000),
    ).toBe(true);
    expect(
      checked.messages
        .filter((m) => m.role === 'user')
        .slice(0, -1)
        .every((m) => m.content.length === 500),
    ).toBe(true);
  });

  it('a question refused while resting does not count toward the session', async () => {
    const t = await token();
    await env.MANIFESTS.put(AGENT_CONFIG_KEY, JSON.stringify({ enabled: true, dailyBudgetUsd: 0 }));
    for (let i = 0; i < 25; i++)
      expect(await (await ask(t, `Q${i}`)).json()).toMatchObject({ error: 'resting' });
    await env.MANIFESTS.delete(AGENT_CONFIG_KEY);
    resetAgentConfigCache();
    const res = await ask(t, 'Now?');
    expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
    await res.text();
    expect(calls).toBe(1);
  });

  it('refuses a body over 32 KB by its bytes, and by its declared length before reading it', async () => {
    const t = await token();
    const wide = { token: t, messages: [{ role: 'user', content: '答'.repeat(11_000) }] };
    expect(JSON.stringify(wide).length).toBeLessThan(32 * 1024);
    expect(await (await post('/api/agent/chat', wide)).json()).toEqual({ error: 'invalid-request' });
    const declared = await call('/api/agent/chat', {
      method: 'POST',
      body: JSON.stringify({ token: t, messages: [{ role: 'user', content: 'Hi' }] }),
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'content-length': String(64 * 1024) },
    });
    expect(await declared.json()).toEqual({ error: 'invalid-request' });
    expect(calls).toBe(0);
  });
});

describe('budget object', () => {
  const budget = (name: string) => env.AGENT_BUDGET!.get(env.AGENT_BUDGET!.idFromName(name));

  it('lets concurrent reservations fill the ceiling but never pass it', async () => {
    const b = budget('2026-01-01');
    const results = await Promise.all(Array.from({ length: 10 }, () => b.reserve(300, 1000)));
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(await b.spent()).toBe(900);
  });

  it('settles a reservation with the actual cost', async () => {
    const b = budget('2026-01-02');
    const r = await b.reserve(1000, 5000);
    expect(await b.settle(r.id!, 120)).toBe(120);
    // Settling twice changes nothing.
    expect(await b.settle(r.id!, 999)).toBe(120);
  });

  it('keeps a reservation that is never settled (a failed stream)', async () => {
    const b = budget('2026-01-03');
    await b.reserve(1000, 5000);
    expect(await b.spent()).toBe(1000);
  });

  it('starts each UTC date at zero', async () => {
    await budget('2026-01-04').reserve(900, 1000);
    expect((await budget('2026-01-04').reserve(200, 1000)).ok).toBe(false);
    expect((await budget('2026-01-05').reserve(200, 1000)).ok).toBe(true);
  });
});

describe('chat', () => {
  it('streams deltas and checked citations, then done; drops the made-up citation', async () => {
    const res = await ask(await token());
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const ev = await events(res);
    const text = ev
      .filter(([e]) => e === 'delta')
      .map(([, d]) => d['text'])
      .join('');
    expect(text).toBe('Brian led the Vue 3 migration at Acme and invented one.');
    expect(ev.filter(([e]) => e === 'citation').map(([, d]) => d)).toEqual([
      {
        entity: { type: 'achievement', id: 'vue-3-migration' },
        title: 'Vue 3 migration',
        url: '/achievements/vue-3-migration',
      },
      { entity: { type: 'role', id: 'acme' }, title: 'Principal Engineer at Acme', url: '/timeline#acme' },
    ]);
    expect(ev.at(-1)).toEqual(['done', { outcome: 'answered' }]);
    // The first citation arrives before the text that follows it.
    expect(ev.findIndex(([e]) => e === 'citation')).toBeLessThan(ev.findLastIndex(([e]) => e === 'delta'));
  });

  it('writes a redacted transcript with no IP, after the answer', async () => {
    const t = await token('sid-1');
    await (
      await call('/api/agent/chat', {
        method: 'POST',
        body: JSON.stringify({
          token: t,
          messages: [
            { role: 'user', content: 'I am jane@example.com, +1 303 555 0100. What did he migrate?' },
          ],
        }),
        headers: {
          origin: ORIGIN,
          'content-type': 'application/json',
          'cf-connecting-ip': '203.0.113.9',
          'user-agent': 'UA/1',
        },
      })
    ).text();
    await waitOnExecutionContext(ctx);
    const [entry, ...rest] = await transcripts();
    expect(rest).toHaveLength(0);
    expect(entry).toMatchObject({
      sid: 'sid-1',
      n: 1,
      contentVersion: 'c1',
      provider: 'fake',
      model: 'fake',
      question: 'I am [email], [phone]. What did he migrate?',
      answer: 'Brian led the Vue 3 migration at Acme and invented one.',
      rejectedCitations: 1,
      outcome: 'answered',
    });
    expect(entry!.citations.map((c) => c.chunkId)).toEqual(['achievement:vue-3-migration#1', 'role:acme#1']);
    expect(entry!.usage).not.toBeNull();
    const raw = JSON.stringify(entry);
    expect(raw).not.toContain('203.0.113.9');
    expect(raw).not.toContain('UA/1');
    const keys = (await env.AGENT_LOGS!.list()).objects.map((o) => o.key);
    expect(keys).toEqual([`transcripts/${new Date().toISOString().slice(0, 10)}/sid-1/1.json`]);
  });

  it('a logging failure does not affect the answer', async () => {
    const broken = { put: async () => Promise.reject(new Error('R2 down')) } as unknown as R2Bucket;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const ev = await events(
      await ask(await token(), 'What did Brian migrate?', testEnv({ AGENT_LOGS: broken })),
    );
    expect(ev.at(-1)).toEqual(['done', { outcome: 'answered' }]);
  });

  it('replaces a refusal with the standard decline', async () => {
    setFakeScript(() => ({ deltas: ['partial'], refusal: true }));
    const ev = await events(await ask(await token()));
    expect(ev.at(-1)).toEqual([
      'done',
      {
        outcome: 'declined',
        replaceText: expect.stringContaining("I can only answer questions about Brian Freeman's career"),
      },
    ]);
  });

  it('reports a provider failure as an error event and keeps the reservation', async () => {
    setFakeScript(() => ({ deltas: ['Half an'], fail: new Error('connection reset') }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const ev = await events(await ask(await token('sid-fail')));
    expect(ev.at(-1)).toEqual(['error', { error: 'provider-error' }]);
    await waitOnExecutionContext(ctx);
    const [entry] = await transcripts();
    expect(entry).toMatchObject({
      outcome: 'failed',
      usage: null,
      costMicroUsd: null,
      error: 'connection reset',
    });
  });

  it('settles the day budget with the actual cost', async () => {
    const today = env.AGENT_BUDGET!.get(env.AGENT_BUDGET!.idFromName(new Date().toISOString().slice(0, 10)));
    const before = await today.spent();
    setFakeScript(() => ({
      deltas: ['ok'],
      usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
    }));
    await (await ask(await token())).text();
    await waitOnExecutionContext(ctx);
    // fake prices: 100 × 0.10 + 10 × 0.50 = 15 micro-dollars.
    expect((await today.spent()) - before).toBe(15);
  });
});
