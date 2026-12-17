/** The agent API on the site's own Worker (openspec career-agent). */
export const API_BASE = '/api/agent';

export type AgentState = 'available' | 'resting' | 'off';

export interface AgentStatus {
  state: AgentState;
  /** When a resting agent is back (ISO time). */
  until?: string;
  turnstileSiteKey: string | null;
}

export interface Citation {
  entity: { type: 'profile' | 'role' | 'achievement' | 'caseStudy' | 'skill' | 'patent'; id: string };
  title: string;
  url: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type AgentErrorCode =
  | 'off'
  | 'resting'
  | 'rate-limited'
  | 'conversation-full'
  | 'too-long'
  | 'session-expired'
  | 'invalid-session'
  | 'human-check-failed'
  | 'provider-error'
  | 'unavailable'
  | 'network';

/** A refusal or failure, typed so the panel can say which limit was reached and what to do. */
export class AgentError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    readonly detail: { retryAfter?: number; until?: string } = {},
  ) {
    super(code);
    this.name = 'AgentError';
  }
}

const KNOWN = new Set<string>([
  'off',
  'resting',
  'rate-limited',
  'conversation-full',
  'too-long',
  'session-expired',
  'invalid-session',
  'human-check-failed',
  'provider-error',
  'unavailable',
]);

async function errorFrom(res: Response): Promise<AgentError> {
  let body: { error?: string; retryAfter?: number; until?: string } = {};
  try {
    body = (await res.json()) as typeof body;
  } catch {
    /* not JSON */
  }
  const code = body.error && KNOWN.has(body.error) ? (body.error as AgentErrorCode) : 'unavailable';
  return new AgentError(code, {
    ...(typeof body.retryAfter === 'number' ? { retryAfter: body.retryAfter } : {}),
    ...(typeof body.until === 'string' ? { until: body.until } : {}),
  });
}

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/${path}`, { credentials: 'same-origin', ...init });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new AgentError('network');
  }
  if (!res.ok) throw await errorFrom(res);
  return res;
}

const post = (path: string, body: unknown, signal?: AbortSignal) =>
  send(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });

export async function getStatus(): Promise<AgentStatus> {
  return (await (await send('status')).json()) as AgentStatus;
}

/** Start a session after the human check. Returns the session token and when it expires (ms since the epoch). */
export async function createSession(turnstileToken: string): Promise<{ token: string; expiresAt: number }> {
  const body = (await (await post('session', { turnstileToken })).json()) as {
    token: string;
    expiresAt: string;
  };
  return { token: body.token, expiresAt: Date.parse(body.expiresAt) };
}

export interface ChatHandlers {
  onDelta(text: string): void;
  onCitation(citation: Citation): void;
}

export interface ChatResult {
  outcome: 'answered' | 'declined';
  /** Set when the whole answer must be replaced (a declined question). */
  replaceText?: string;
}

/** Ask a question; streams the answer through `handlers` and resolves when it is complete. */
export async function chat(
  token: string,
  messages: ChatMessage[],
  handlers: ChatHandlers,
  signal?: AbortSignal,
): Promise<ChatResult> {
  const res = await post('chat', { token, messages }, signal);
  if (!res.body) throw new AgentError('unavailable');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      throw new AgentError('network');
    }
    if (chunk.value) buffer += decoder.decode(chunk.value, { stream: true });
    let end = buffer.indexOf('\n\n');
    while (end >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      end = buffer.indexOf('\n\n');
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const raw = /^data: (.+)$/m.exec(block)?.[1];
      if (!event || !raw) continue;
      const data = JSON.parse(raw) as Record<string, unknown>;
      if (event === 'delta' && typeof data['text'] === 'string') handlers.onDelta(data['text']);
      else if (event === 'citation') handlers.onCitation(data as unknown as Citation);
      else if (event === 'error') throw new AgentError('provider-error');
      else if (event === 'done') {
        return {
          outcome: data['outcome'] === 'declined' ? 'declined' : 'answered',
          ...(typeof data['replaceText'] === 'string' ? { replaceText: data['replaceText'] } : {}),
        };
      }
    }
    if (chunk.done) throw new AgentError('network');
  }
}
