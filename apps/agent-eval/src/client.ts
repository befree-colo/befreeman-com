import type { HistoryMessage } from './cases';
import type { Transcript } from './grade';

export interface ClientOptions {
  /** The site, e.g. `https://staging.example.com`. */
  baseUrl: string;
  /** `AGENT_EVAL_SECRET`: lets the run start sessions without Turnstile (staging only). */
  evalKey?: string;
  fetch?: typeof fetch;
  /** Waits out a rate limit; tests replace it. */
  sleep?: (ms: number) => Promise<void>;
  /** How many times to wait out a rate limit for one question before giving up. */
  maxWaits?: number;
  log?: (line: string) => void;
}

interface ApiError {
  status: number;
  code: string;
  retryAfter?: number;
}

/**
 * Talks to `/api/agent/*` as the panel does: one session, then one streamed answer per question. Waits out the
 * per-IP rate limit, and starts a new session when one is full or expires.
 */
export class AgentClient {
  private token: string | null = null;
  private readonly fetch: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly origin: string;

  constructor(private readonly options: ClientOptions) {
    this.fetch = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.origin = new URL(options.baseUrl).origin;
  }

  private post(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return this.fetch(new URL(`/api/agent/${path}`, this.origin), {
      method: 'POST',
      // The API takes posts from the site's own origin only.
      headers: { 'content-type': 'application/json', origin: this.origin, ...headers },
      body: JSON.stringify(body),
    });
  }

  private static async error(res: Response): Promise<ApiError> {
    let body: { error?: string; retryAfter?: number } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      /* not JSON */
    }
    return {
      status: res.status,
      code: body.error ?? `http-${res.status}`,
      ...(typeof body.retryAfter === 'number' ? { retryAfter: body.retryAfter } : {}),
    };
  }

  /** The agent's state: `available`, `resting` (the day's budget is spent) or `off`. */
  async status(): Promise<{ state: string; until?: string }> {
    const res = await this.fetch(new URL('/api/agent/status', this.origin));
    if (!res.ok) throw new Error(`the agent's status answered ${res.status}`);
    return (await res.json()) as { state: string; until?: string };
  }

  /** Start a session. Without an eval key this only works against the local stand-in, which takes any token. */
  async startSession(): Promise<void> {
    for (let waits = 0; ; waits++) {
      const res = await this.post(
        'session',
        { turnstileToken: 'agent-eval' },
        this.options.evalKey ? { 'x-agent-eval-key': this.options.evalKey } : {},
      );
      if (res.ok) {
        this.token = ((await res.json()) as { token: string }).token;
        return;
      }
      const e = await AgentClient.error(res);
      if (e.code !== 'rate-limited' || waits >= (this.options.maxWaits ?? 5))
        throw new Error(`could not start a session: ${e.code}`);
      await this.wait(e, 'session');
    }
  }

  private async wait(e: ApiError, what: string) {
    const seconds = e.retryAfter ?? 60;
    this.options.log?.(`  rate-limited (${what}); waiting ${seconds}s`);
    await this.sleep(seconds * 1000);
  }

  /** Ask `question` after `history`, and read the whole streamed answer. */
  async ask(question: string, history: HistoryMessage[] = []): Promise<Transcript> {
    const messages = [...history, { role: 'user', content: question }];
    let renewed = false;
    for (let waits = 0; ;) {
      if (!this.token) await this.startSession();
      const res = await this.post('chat', { token: this.token, messages });
      if (res.ok) return readStream(res);
      const e = await AgentClient.error(res);
      if (e.code === 'rate-limited' && waits < (this.options.maxWaits ?? 5)) {
        waits++;
        await this.wait(e, 'chat');
      } else if (['conversation-full', 'session-expired', 'invalid-session'].includes(e.code) && !renewed) {
        renewed = true;
        this.token = null;
      } else {
        return { text: '', citations: [], outcome: 'failed', error: `${e.status} ${e.code}` };
      }
    }
  }
}

/** Read the API's server-sent events into a transcript. */
export async function readStream(res: Response): Promise<Transcript> {
  if (!res.body) return { text: '', citations: [], outcome: 'failed', error: 'no response body' };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  const citations: string[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const raw = /^data: (.+)$/m.exec(block)?.[1];
      if (!event || !raw) continue;
      const data = JSON.parse(raw) as Record<string, unknown>;
      if (event === 'delta' && typeof data['text'] === 'string') text += data['text'];
      else if (event === 'citation') {
        const entity = data['entity'] as { type?: string; id?: string } | undefined;
        if (entity?.type && entity.id) citations.push(`${entity.type}:${entity.id}`);
      } else if (event === 'error')
        return { text, citations, outcome: 'failed', error: `stream error: ${String(data['error'])}` };
      else if (event === 'done') {
        const declined = data['outcome'] === 'declined';
        return {
          text: typeof data['replaceText'] === 'string' ? data['replaceText'] : text,
          citations,
          outcome: declined ? 'declined' : 'answered',
        };
      }
    }
    if (done) return { text, citations, outcome: 'failed', error: 'the stream ended without a done event' };
  }
}
