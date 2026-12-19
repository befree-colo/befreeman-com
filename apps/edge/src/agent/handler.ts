import {
  CitationParser,
  costMicroUsd,
  createAnthropicProvider,
  createFakeProvider,
  createWorkersAiProvider,
  declineText,
  estimateTokens,
  prepareCorpus,
  redact,
  worstCaseMicroUsd,
} from '@befreeman/agent-core';
import type {
  AgentMessage,
  AgentProvider,
  Citation,
  FakeScript,
  PreparedCorpus,
  Usage,
} from '@befreeman/agent-core';
import type { CareerContentBundle } from '@befreeman/content';
import type { Env } from '../env';
import { readLiveManifest } from '../manifest';
import { readAgentConfig } from './config';
import type { AgentConfig } from './config';
import { SESSION_TTL_S, sameSecret, signSession, verifySession } from './token';
import { verifyTurnstile } from './turnstile';

/** Limits from the career-agent spec; docs/operations.md says how to tune them. */
export const LIMITS = {
  questionChars: 500,
  /** Earlier answers can be longer than questions, but not unboundedly. */
  answerChars: 4000,
  /** Turns (a question and its answer) of history sent to the model. */
  turns: 10,
  questionsPerSession: 20,
  maxTokens: 2000,
  bodyBytes: 32 * 1024,
} as const;

export type AgentErrorCode =
  | 'off'
  | 'resting'
  | 'rate-limited'
  | 'conversation-full'
  | 'too-long'
  | 'invalid-request'
  | 'session-expired'
  | 'invalid-session'
  | 'human-check-failed'
  | 'forbidden-origin'
  | 'unsupported-media-type'
  | 'method-not-allowed'
  | 'not-found'
  | 'unavailable'
  | 'provider-error';

const STATUS: Record<AgentErrorCode, number> = {
  off: 503,
  resting: 503,
  'rate-limited': 429,
  'conversation-full': 429,
  'too-long': 400,
  'invalid-request': 400,
  'session-expired': 401,
  'invalid-session': 401,
  'human-check-failed': 403,
  'forbidden-origin': 403,
  'unsupported-media-type': 415,
  'method-not-allowed': 405,
  'not-found': 404,
  unavailable: 503,
  'provider-error': 502,
};

const NO_STORE = { 'cache-control': 'no-store' };

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...NO_STORE, ...headers },
  });
}

export function agentError(
  code: AgentErrorCode,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Response {
  return json(STATUS[code], { error: code, ...extra }, headers);
}

/** The next UTC midnight, when a spent daily budget resets. */
export function nextUtcMidnight(now = Date.now()): string {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
}

export const utcDate = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

const clientIp = (request: Request) => request.headers.get('cf-connecting-ip') ?? 'unknown';

// ---- Corpus, cached per isolate by content version ----

const corpora = new Map<string, PreparedCorpus>();

/** The corpus for the live content version, read from R2 once per isolate and version. */
export async function liveCorpus(env: Env): Promise<PreparedCorpus | null> {
  const manifest = await readLiveManifest(env);
  if (!manifest) return null;
  const version = manifest.content.version;
  const hit = corpora.get(version);
  if (hit) return hit;
  const object = await env.ARTIFACTS.get(manifest.content.url.replace(/^\//, ''));
  if (!object) return null;
  const prepared = prepareCorpus((await object.json()) as CareerContentBundle);
  // Keep the newest two: the live version, and the one before it while a content release settles.
  if (corpora.size >= 2) corpora.delete(corpora.keys().next().value as string);
  corpora.set(version, prepared);
  return prepared;
}

// ---- Provider ----

let fakeScript: FakeScript = (request) => {
  // Cites the first two chunks of the prompt, so the local stand-in and tests see real citations.
  const ids = [...request.system.matchAll(/<chunk id="([^"]+)"/g)].slice(0, 2).map((m) => m[1]);
  return {
    deltas: ['From the site: ', `first fact [[cite:${ids[0]}]]`, `, second fact [[cite:${ids[1]}]].`],
  };
};

/** Tests: script the `fake` provider. */
export function setFakeScript(script: FakeScript): void {
  fakeScript = script;
}

export function providerFor(env: Env): AgentProvider {
  const model = env.AGENT_MODEL || undefined;
  switch (env.AGENT_PROVIDER || 'anthropic') {
    case 'workers-ai':
      if (!env.AI) throw new Error('AGENT_PROVIDER is workers-ai but the AI binding is missing');
      return createWorkersAiProvider({ ai: env.AI, ...(model ? { model } : {}) });
    case 'fake':
      return createFakeProvider((r) => fakeScript(r));
    case 'anthropic':
      if (!env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');
      return createAnthropicProvider({ apiKey: env.ANTHROPIC_API_KEY, ...(model ? { model } : {}) });
    default:
      throw new Error(`unknown AGENT_PROVIDER "${env.AGENT_PROVIDER}"`);
  }
}

function modelName(env: Env): string {
  if (env.AGENT_MODEL) return env.AGENT_MODEL;
  return env.AGENT_PROVIDER === 'workers-ai'
    ? '@cf/google/gemma-4-26b-a4b-it'
    : env.AGENT_PROVIDER === 'fake'
      ? 'fake'
      : 'claude-haiku-5-5';
}

// ---- Budget ----

const budgetFor = (env: Env, now = Date.now()) =>
  env.AGENT_BUDGET?.get(env.AGENT_BUDGET.idFromName(utcDate(now)));

/** The worst case of the smallest question: the system prompt plus one question, and `maxTokens` of output. */
function floorMicroUsd(env: Env, corpus: PreparedCorpus): number {
  return worstCaseMicroUsd(
    modelName(env),
    estimateTokens(corpus.system) + estimateTokens('x'.repeat(LIMITS.questionChars)),
    LIMITS.maxTokens,
  );
}

type State = { state: 'available' } | { state: 'resting'; until: string } | { state: 'off' };

async function agentState(env: Env, config: AgentConfig): Promise<State> {
  // The same bindings `chat` needs, so the status never offers a question that would be answered `off`.
  if (!config.enabled || !env.AGENT_BUDGET || !env.AGENT_SESSION || !env.AGENT_SESSION_SECRET)
    return { state: 'off' };
  // Without both halves of Turnstile no visitor can pass the human check: say the agent is off rather
  // than let every question end in "the check didn't pass".
  if (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET) return { state: 'off' };
  const corpus = await liveCorpus(env);
  if (!corpus) return { state: 'off' };
  const spent = (await budgetFor(env)?.spent()) ?? 0;
  if (spent + floorMicroUsd(env, corpus) > config.dailyBudgetUsd * 1e6)
    return { state: 'resting', until: nextUtcMidnight() };
  return { state: 'available' };
}

// ---- Endpoints ----

async function status(env: Env): Promise<Response> {
  const config = await readAgentConfig(env);
  const state = await agentState(env, config);
  return json(200, { ...state, turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null });
}

/** The body as text, or null past `max` bytes: refused by its declared length, or as soon as reading passes it. */
async function readBody(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const text = await readBody(request, LIMITS.bodyBytes);
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function session(request: Request, env: Env): Promise<Response> {
  const config = await readAgentConfig(env);
  if (!config.enabled || !env.AGENT_SESSION_SECRET) return agentError('off');
  const body = await readJson(request);
  if (!body) return agentError('invalid-request');
  const ip = clientIp(request);
  if (env.AGENT_SESSION_LIMIT && !(await env.AGENT_SESSION_LIMIT.limit({ key: ip })).success)
    return agentError('rate-limited', { retryAfter: 60 }, { 'retry-after': '60' });

  // Staging only: the red-team run proves itself with AGENT_EVAL_SECRET instead of a human check. Production has
  // no such secret, so the header is ignored there.
  const evalKey = request.headers.get('x-agent-eval-key');
  const isEval = !!(evalKey && env.AGENT_EVAL_SECRET && (await sameSecret(evalKey, env.AGENT_EVAL_SECRET)));
  if (
    !isEval &&
    !(await verifyTurnstile(body['turnstileToken'], env.TURNSTILE_SECRET, ip === 'unknown' ? null : ip))
  )
    return agentError('human-check-failed');

  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_S;
  const token = await signSession({ sid: crypto.randomUUID(), exp }, env.AGENT_SESSION_SECRET);
  return json(200, { token, expiresAt: new Date(exp * 1000).toISOString() });
}

/**
 * Validate the history the browser sent, and keep the last `LIMITS.turns` turns ending with the new question.
 * Lengths are checked only on what is kept, so a long conversation never locks itself out: the new question must
 * fit `questionChars`, and a kept earlier message is cut to its limit (an answer can run past `answerChars`).
 */
export function checkMessages(
  value: unknown,
): { ok: true; messages: AgentMessage[] } | { ok: false; code: 'invalid-request' | 'too-long' } {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100)
    return { ok: false, code: 'invalid-request' };
  const messages: AgentMessage[] = [];
  for (const m of value as unknown[]) {
    if (!m || typeof m !== 'object') return { ok: false, code: 'invalid-request' };
    const { role, content } = m as { role?: unknown; content?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string')
      return { ok: false, code: 'invalid-request' };
    const text = content.trim();
    if (!text) return { ok: false, code: 'invalid-request' };
    messages.push({ role, content: text });
  }
  const question = messages.at(-1);
  if (question?.role !== 'user') return { ok: false, code: 'invalid-request' };
  if (question.content.length > LIMITS.questionChars) return { ok: false, code: 'too-long' };
  const kept = messages.slice(-(LIMITS.turns * 2 - 1));
  while (kept[0]?.role === 'assistant') kept.shift();
  const limit = (role: AgentMessage['role']) => (role === 'user' ? LIMITS.questionChars : LIMITS.answerChars);
  return {
    ok: true,
    messages: kept.map((m) =>
      m.content.length > limit(m.role) ? { ...m, content: m.content.slice(0, limit(m.role)) } : m,
    ),
  };
}

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

export interface Transcript {
  at: string;
  sid: string;
  n: number;
  contentVersion: string;
  provider: string;
  model: string;
  question: string;
  answer: string;
  citations: { entity: Citation['entity']; chunkId: string }[];
  rejectedCitations: number;
  usage: Usage | null;
  costMicroUsd: number | null;
  latencyMs: number;
  outcome: 'answered' | 'declined' | 'failed';
  error?: string;
}

async function chat(request: Request, env: Env, waitUntil: (p: Promise<unknown>) => void): Promise<Response> {
  const config = await readAgentConfig(env);
  if (!config.enabled || !env.AGENT_SESSION_SECRET || !env.AGENT_SESSION || !env.AGENT_BUDGET)
    return agentError('off');
  const body = await readJson(request);
  if (!body) return agentError('invalid-request');
  const checked = checkMessages(body['messages']);
  if (!checked.ok)
    return agentError(checked.code, checked.code === 'too-long' ? { max: LIMITS.questionChars } : {});

  const verdict = await verifySession(body['token'], env.AGENT_SESSION_SECRET);
  if (!verdict.ok) return agentError(verdict.reason === 'expired' ? 'session-expired' : 'invalid-session');
  const { sid } = verdict.claims;

  if (env.AGENT_CHAT_LIMIT && !(await env.AGENT_CHAT_LIMIT.limit({ key: clientIp(request) })).success) {
    return agentError('rate-limited', { retryAfter: 60 }, { 'retry-after': '60' });
  }
  const corpus = await liveCorpus(env);
  if (!corpus) return agentError('unavailable');
  let provider: AgentProvider;
  try {
    provider = providerFor(env);
  } catch (error) {
    console.error(JSON.stringify({ event: 'agent-misconfigured', message: (error as Error).message }));
    return agentError('unavailable');
  }

  const now = Date.now();
  const budget = env.AGENT_BUDGET.get(env.AGENT_BUDGET.idFromName(utcDate(now)));
  const inputTokens =
    estimateTokens(corpus.system) + checked.messages.reduce((n, m) => n + estimateTokens(m.content), 0);
  const reservation = await budget.reserve(
    worstCaseMicroUsd(provider.model, inputTokens, LIMITS.maxTokens),
    Math.floor(config.dailyBudgetUsd * 1e6),
  );
  if (!reservation.ok || !reservation.id) return agentError('resting', { until: nextUtcMidnight(now) });
  const reservationId = reservation.id;
  // Counted only now, so a question refused as resting or unavailable doesn't use up the conversation.
  const taken = await env.AGENT_SESSION.get(env.AGENT_SESSION.idFromName(sid)).take(
    LIMITS.questionsPerSession,
  );
  if (!taken.ok) {
    await budget.settle(reservationId, 0);
    return agentError('conversation-full', { max: LIMITS.questionsPerSession });
  }

  const question = checked.messages.at(-1)?.content ?? '';
  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const send = (event: string, data: unknown) =>
    writer.write(encoder.encode(sse(event, data))).catch(() => undefined);

  const run = async () => {
    const parser = new CitationParser(corpus.chunks);
    let answer = '';
    let usage: Usage | null = null;
    let outcome: Transcript['outcome'] = 'answered';
    let error: string | undefined;
    try {
      for await (const event of provider.stream({
        system: corpus.system,
        messages: checked.messages,
        maxTokens: LIMITS.maxTokens,
        signal: request.signal,
      })) {
        if (event.type === 'text') {
          const { text, citations } = parser.push(event.text);
          answer += text;
          if (text) await send('delta', { text });
          for (const c of citations) await send('citation', { entity: c.entity, title: c.title, url: c.url });
        } else if (event.type === 'refusal') {
          outcome = 'declined';
        } else {
          usage = event.usage;
        }
      }
      const rest = parser.end();
      answer += rest.text;
      if (outcome === 'declined') {
        answer = declineText(corpus.name);
        await send('done', { outcome, replaceText: answer });
      } else {
        if (rest.text) await send('delta', { text: rest.text });
        for (const c of rest.citations)
          await send('citation', { entity: c.entity, title: c.title, url: c.url });
        await send('done', { outcome });
      }
    } catch (e) {
      outcome = 'failed';
      error = (e as Error).message;
      console.error(
        JSON.stringify({ event: 'agent-provider-error', provider: provider.name, message: error }),
      );
      await send('error', { error: 'provider-error' });
    } finally {
      await writer.close().catch(() => undefined);
    }

    // With usage, the reservation becomes the actual cost; without it (a failed stream), it stays in full.
    const cost = usage ? costMicroUsd(provider.model, usage) : null;
    if (cost !== null) await budget.settle(reservationId, cost);

    const transcript: Transcript = {
      at: new Date(now).toISOString(),
      sid,
      n: taken.count,
      contentVersion: corpus.contentVersion,
      provider: provider.name,
      model: provider.model,
      question: redact(question),
      answer: redact(answer),
      citations: parser.citations.map((c) => ({ entity: c.entity, chunkId: c.chunkId })),
      rejectedCitations: parser.rejected,
      usage,
      costMicroUsd: cost,
      latencyMs: Date.now() - now,
      outcome,
      ...(error ? { error } : {}),
    };
    if (env.AGENT_LOGS) {
      try {
        await env.AGENT_LOGS.put(
          `transcripts/${utcDate(now)}/${sid}/${taken.count}.json`,
          JSON.stringify(transcript),
          {
            httpMetadata: { contentType: 'application/json' },
          },
        );
      } catch (e) {
        console.error(JSON.stringify({ event: 'agent-log-failed', message: (e as Error).message }));
      }
    }
  };
  waitUntil(run());

  return new Response(readable, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    },
  });
}

// ---- Routing ----

const ROUTES: Record<
  string,
  {
    methods: string[];
    handle: (request: Request, env: Env, waitUntil: (p: Promise<unknown>) => void) => Promise<Response>;
  }
> = {
  '/api/agent/status': { methods: ['GET', 'HEAD'], handle: (_r, env) => status(env) },
  '/api/agent/session': { methods: ['POST'], handle: (r, env) => session(r, env) },
  '/api/agent/chat': { methods: ['POST'], handle: chat },
};

/**
 * `/api/agent/*`. `status` is GET/HEAD; `session` and `chat` are POST only, from the site's own origin, with a
 * JSON body. Anything else under `/api/agent/` is 404, like the rest of `/api/*`.
 */
export async function handleAgent(
  request: Request,
  env: Env,
  path: string,
  waitUntil: (p: Promise<unknown>) => void,
): Promise<Response> {
  const route = ROUTES[path];
  if (!route) return agentError('not-found');
  if (!route.methods.includes(request.method))
    return agentError('method-not-allowed', {}, { allow: route.methods.join(', ') });
  if (request.method === 'POST') {
    if (request.headers.get('origin') !== new URL(request.url).origin) return agentError('forbidden-origin');
    if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json'))
      return agentError('unsupported-media-type');
  }
  const res = await route.handle(request, env, waitUntil);
  return request.method === 'HEAD' ? new Response(null, res) : res;
}
