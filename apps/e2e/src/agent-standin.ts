/**
 * The agent API (`/api/agent/*`) for the compose server: the Worker's protocol, answered by `agent-core`'s
 * `fake` provider, with no Durable Objects, R2 or Turnstile behind it. Not a copy of the Worker's limits: only
 * what the browser can observe.
 *
 * Its state comes from the `bf-agent-sim` cookie (so parallel browser tests don't step on each other), then
 * `BF_AGENT_STATE`, then `available`:
 *
 *   available     answers with two citations
 *   off           status `off`; session and chat answer 503 `off`
 *   resting       status `resting` until the next UTC midnight; chat answers 503 `resting`
 *   rate-limited  chat answers 429 `rate-limited`
 *   error         chat streams part of an answer, then an `error` event
 *
 * The human check uses Turnstile's always-passing test site key. Any non-empty token starts a session.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { CitationParser, createFakeProvider, prepareCorpus } from '@befreeman/agent-core';
import type { AgentMessage, FakeScript, PreparedCorpus } from '@befreeman/agent-core';
import type { CareerContentBundle } from '@befreeman/content';

export const SIM_COOKIE = 'bf-agent-sim';
export const SIM_STATES = ['available', 'off', 'resting', 'rate-limited', 'error'] as const;
export type SimState = (typeof SIM_STATES)[number];

/** Turnstile's documented test site key that always passes. */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';

const QUESTION_CHARS = 500;
const QUESTIONS_PER_SESSION = 20;

const isSimState = (v: unknown): v is SimState =>
  typeof v === 'string' && (SIM_STATES as readonly string[]).includes(v);

function simState(req: IncomingMessage): SimState {
  const cookie = /(?:^|;\s*)bf-agent-sim=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
  if (isSimState(cookie)) return cookie;
  const env = process.env['BF_AGENT_STATE'];
  return isSimState(env) ? env : 'available';
}

const nextUtcMidnight = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
};

/** Cite the first achievement and the first role in the prompt: two entities, so two citations. */
const answer: FakeScript = (request) => {
  const ids = [...request.system.matchAll(/<chunk id="([^"]+)"/g)].map((m) => m[1] ?? '');
  const first = (type: string) => ids.find((id) => id.startsWith(`${type}:`));
  return {
    deltas: [
      'From the site: ',
      `first fact [[cite:${first('achievement')}]]`,
      `, second fact [[cite:${first('role')}]].`,
    ],
  };
};
const failing: FakeScript = () => ({
  deltas: ['Starting an answer'],
  fail: new Error('the provider dropped the connection'),
});

/** Send a JSON answer; true, for `handleAgent` to return. */
function json(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): true {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
  return true;
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  let text = '';
  for await (const chunk of req) {
    text += String(chunk);
    if (text.length > 32 * 1024) return null;
  }
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function checkMessages(value: unknown): AgentMessage[] | 'invalid-request' | 'too-long' {
  if (!Array.isArray(value) || value.length === 0) return 'invalid-request';
  const messages: AgentMessage[] = [];
  for (const m of value as { role?: unknown; content?: unknown }[]) {
    if ((m?.role !== 'user' && m?.role !== 'assistant') || typeof m.content !== 'string' || !m.content.trim())
      return 'invalid-request';
    if (m.role === 'user' && m.content.trim().length > QUESTION_CHARS) return 'too-long';
    messages.push({ role: m.role, content: m.content.trim() });
  }
  return messages.at(-1)?.role === 'user' ? messages : 'invalid-request';
}

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/** Questions asked per session token. */
const sessions = new Map<string, number>();
const corpora = new Map<string, PreparedCorpus>();

/**
 * Answer `/api/agent/*`. `bundle` loads the live content bundle; the corpus is prepared once per version.
 * Returns false for any other path.
 */
export async function handleAgent(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  bundle: () => Promise<CareerContentBundle>,
): Promise<boolean> {
  if (!path.startsWith('/api/agent/')) return false;
  const state = simState(req);
  const route = path.slice('/api/agent/'.length);
  const methods =
    route === 'status' ? ['GET', 'HEAD'] : route === 'session' || route === 'chat' ? ['POST'] : null;
  if (!methods) return json(res, 404, { error: 'not-found' });
  if (!methods.includes(req.method ?? 'GET'))
    return json(res, 405, { error: 'method-not-allowed' }, { allow: methods.join(', ') });
  if (req.method === 'POST') {
    const origin = `http://${req.headers.host ?? ''}`;
    if (req.headers.origin !== origin) return json(res, 403, { error: 'forbidden-origin' });
    if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json'))
      return json(res, 415, { error: 'unsupported-media-type' });
  }

  if (route === 'status') {
    const status =
      state === 'off'
        ? { state: 'off' }
        : state === 'resting'
          ? { state: 'resting', until: nextUtcMidnight() }
          : { state: 'available' };
    return json(res, 200, { ...status, turnstileSiteKey: TURNSTILE_TEST_SITE_KEY });
  }

  const body = await readBody(req);
  if (state === 'off') return json(res, 503, { error: 'off' });
  if (!body) return json(res, 400, { error: 'invalid-request' });

  if (route === 'session') {
    if (typeof body['turnstileToken'] !== 'string' || !body['turnstileToken'])
      return json(res, 403, { error: 'human-check-failed' });
    const token = randomUUID();
    sessions.set(token, 0);
    return json(res, 200, { token, expiresAt: new Date(Date.now() + 2 * 3600 * 1000).toISOString() });
  }

  // chat
  const messages = checkMessages(body['messages']);
  if (typeof messages === 'string')
    return json(res, 400, { error: messages, ...(messages === 'too-long' ? { max: QUESTION_CHARS } : {}) });
  const token = typeof body['token'] === 'string' ? body['token'] : '';
  const asked = sessions.get(token);
  if (asked === undefined) return json(res, 401, { error: 'invalid-session' });
  if (state === 'rate-limited')
    return json(res, 429, { error: 'rate-limited', retryAfter: 60 }, { 'retry-after': '60' });
  if (asked >= QUESTIONS_PER_SESSION)
    return json(res, 429, { error: 'conversation-full', max: QUESTIONS_PER_SESSION });
  if (state === 'resting') return json(res, 503, { error: 'resting', until: nextUtcMidnight() });
  sessions.set(token, asked + 1);

  const content = await bundle();
  let corpus = corpora.get(content.version);
  if (!corpus) corpora.set(content.version, (corpus = prepareCorpus(content)));

  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
  const parser = new CitationParser(corpus.chunks);
  const provider = createFakeProvider(state === 'error' ? failing : answer);
  const send = (event: string, data: unknown) => res.write(sse(event, data));
  try {
    for await (const event of provider.stream({ system: corpus.system, messages, maxTokens: 2000 })) {
      if (event.type !== 'text') continue;
      const { text, citations } = parser.push(event.text);
      if (text) send('delta', { text });
      for (const c of citations) send('citation', { entity: c.entity, title: c.title, url: c.url });
    }
    const rest = parser.end();
    if (rest.text) send('delta', { text: rest.text });
    for (const c of rest.citations) send('citation', { entity: c.entity, title: c.title, url: c.url });
    send('done', { outcome: 'answered' });
  } catch {
    send('error', { error: 'provider-error' });
  }
  res.end();
  return true;
}
