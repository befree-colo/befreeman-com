import { AgentError, chat, createSession, getStatus } from './api';
import type { AgentStatus, ChatMessage, Citation } from './api';

/** Longest question the API accepts; the panel counts down to it. */
export const MAX_QUESTION = 500;
const STORAGE_KEY = 'bf-agent';

// What the Worker accepts: keep these in step with `LIMITS` in apps/edge/src/agent/handler.ts.
/** Turns (a question and its answer) of history the Worker keeps. */
export const HISTORY_TURNS = 10;
/** The longest earlier answer the Worker keeps whole. */
export const ANSWER_CHARS = 4000;
/** The messages' size limit: the Worker's 32 KB body limit, less room for the token and the JSON around them. */
export const HISTORY_BYTES = 30 * 1024;

/**
 * The messages to send for `question`: at most the last `HISTORY_TURNS` turns, earlier answers cut to
 * `ANSWER_CHARS`, and the oldest turns dropped until they fit `HISTORY_BYTES`. However long the conversation, its
 * next question is never refused for the history it carries.
 */
export function messagesFor(turns: readonly Turn[], question: string): ChatMessage[] {
  const history: ChatMessage[] = turns
    .filter((t) => t.done && t.text)
    .map((t) => ({ role: t.role, content: t.role === 'assistant' ? t.text.slice(0, ANSWER_CHARS) : t.text }));
  const messages = [...history.slice(-(HISTORY_TURNS * 2 - 2)), { role: 'user' as const, content: question }];
  const size = () => new TextEncoder().encode(JSON.stringify(messages)).byteLength;
  const dropLeadingAnswers = () => {
    while (messages[0]?.role === 'assistant') messages.shift();
  };
  dropLeadingAnswers();
  while (messages.length > 1 && size() > HISTORY_BYTES) {
    messages.shift();
    dropLeadingAnswers();
  }
  return messages;
}

export interface Turn {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  /** Checked citations, one per entity, in the order they arrived. */
  citations: Citation[];
  /** False while an answer streams in. */
  done: boolean;
}

export interface AgentSnapshot {
  turns: Turn[];
  status: AgentStatus | null;
  /** True while a question is being answered (or a session started). */
  busy: boolean;
  /** The last refusal or failure; cleared by the next question. */
  error: AgentError | null;
  /** The question that failed, offered again by "Try again". */
  failedQuestion: string | null;
  /** Whether the panel is open. Kept across navigation, not across reloads. */
  open: boolean;
}

/** Runs the human check (Turnstile) and resolves with its token. Supplied by the panel, which owns the widget. */
export type HumanCheck = () => Promise<string>;

interface Saved {
  v: 1;
  turns: Turn[];
  token: string | null;
  expiresAt: number;
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/**
 * The conversation, shared by the panel and the `/ask` page. It lives in module scope, so remounts (navigation,
 * the page view) see the same conversation, and in `sessionStorage`, so it survives reloads in the tab and ends
 * when the tab closes.
 */
export class ConversationStore {
  private snapshot: AgentSnapshot;
  private readonly listeners = new Set<() => void>();
  private token: string | null = null;
  private expiresAt = 0;
  private nextId = 1;
  private abort: AbortController | null = null;

  constructor(private readonly store: Storage | null = storage()) {
    let turns: Turn[] = [];
    try {
      const saved = JSON.parse(store?.getItem(STORAGE_KEY) ?? 'null') as Saved | null;
      if (saved?.v === 1 && Array.isArray(saved.turns)) {
        turns = saved.turns.filter((t) => t.done);
        this.token = saved.token;
        this.expiresAt = saved.expiresAt;
      }
    } catch {
      /* a broken value starts a new conversation */
    }
    this.nextId = turns.reduce((n, t) => Math.max(n, t.id + 1), 1);
    this.snapshot = { turns, status: null, busy: false, error: null, failedQuestion: null, open: false };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): AgentSnapshot => this.snapshot;

  private set(patch: Partial<AgentSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  private save(): void {
    const saved: Saved = {
      v: 1,
      turns: this.snapshot.turns.filter((t) => t.done),
      token: this.token,
      expiresAt: this.expiresAt,
    };
    try {
      this.store?.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      /* storage full or blocked: the conversation still works in memory */
    }
  }

  setOpen(open: boolean): void {
    if (open !== this.snapshot.open) this.set({ open });
  }

  /** Read the agent's state (available, resting, off). A failure reads as off. */
  async refreshStatus(): Promise<AgentStatus> {
    let status: AgentStatus;
    try {
      status = await getStatus();
    } catch {
      status = { state: 'off', turnstileSiteKey: null };
    }
    this.set({ status });
    return status;
  }

  /** Forget the conversation and its session; the next question needs a new human check. */
  reset(): void {
    this.abort?.abort();
    this.token = null;
    this.expiresAt = 0;
    this.set({ turns: [], busy: false, error: null, failedQuestion: null });
    this.store?.removeItem(STORAGE_KEY);
  }

  private async session(humanCheck: HumanCheck, fresh: boolean, signal: AbortSignal): Promise<string> {
    if (!fresh && this.token && this.expiresAt - Date.now() > 60_000) return this.token;
    let check: string;
    try {
      check = await humanCheck();
    } catch {
      throw new AgentError('human-check-failed');
    }
    // A reset while the check ran forgot this conversation: its session must not outlive it.
    signal.throwIfAborted();
    const s = await createSession(check);
    signal.throwIfAborted();
    this.token = s.token;
    this.expiresAt = s.expiresAt;
    this.save();
    return s.token;
  }

  /** Ask `question`, streaming the answer into a new assistant turn. Refusals and failures land in `error`. */
  async ask(question: string, humanCheck: HumanCheck): Promise<void> {
    const text = question.trim();
    if (!text || this.snapshot.busy) return;
    if (text.length > MAX_QUESTION) {
      this.set({ error: new AgentError('too-long'), failedQuestion: null });
      return;
    }
    const messages = messagesFor(this.snapshot.turns, text);
    const userTurn: Turn = { id: this.nextId++, role: 'user', text, citations: [], done: true };
    const answer: Turn = { id: this.nextId++, role: 'assistant', text: '', citations: [], done: false };
    this.set({ turns: [...this.snapshot.turns, userTurn], busy: true, error: null, failedQuestion: null });
    const controller = new AbortController();
    this.abort = controller;
    const signal = controller.signal;

    const update = (patch: Partial<Turn>) => {
      Object.assign(answer, patch);
      const turns = this.snapshot.turns.some((t) => t.id === answer.id)
        ? this.snapshot.turns.map((t) => (t.id === answer.id ? { ...answer } : t))
        : [...this.snapshot.turns, { ...answer }];
      this.set({ turns });
    };

    try {
      let result;
      for (let attempt = 0; ; attempt++) {
        const token = await this.session(humanCheck, attempt > 0, signal);
        try {
          result = await chat(
            token,
            messages,
            {
              onDelta: (delta) => update({ text: answer.text + delta }),
              onCitation: (c) => update({ citations: [...answer.citations, c] }),
            },
            signal,
          );
          break;
        } catch (error) {
          // An expired session gets one new human check, then the question is asked again.
          const code = error instanceof AgentError ? error.code : null;
          if (attempt === 0 && (code === 'session-expired' || code === 'invalid-session') && !answer.text)
            continue;
          throw error;
        }
      }
      update(
        result.replaceText !== undefined
          ? { text: result.replaceText, citations: [], done: true }
          : { done: true },
      );
      this.set({ busy: false });
      this.save();
    } catch (error) {
      if (signal.aborted) return;
      const failure = error instanceof AgentError ? error : new AgentError('network');
      // The failed question comes off the conversation, so "Try again" asks it again in the same place.
      this.set({
        turns: this.snapshot.turns.filter((t) => t.id !== answer.id && t.id !== userTurn.id),
        busy: false,
        error: failure,
        failedQuestion: text,
      });
      if (failure.code === 'off' || failure.code === 'resting') void this.refreshStatus();
    } finally {
      // A newer question may have started since a reset: its controller isn't this one's to clear.
      if (this.abort === controller) this.abort = null;
    }
  }
}

let shared: ConversationStore | null = null;

/** The one store every mount of this remote on the page uses. */
export function conversation(): ConversationStore {
  shared ??= new ConversationStore();
  return shared;
}

/** Tests: start from an empty module-scope store. */
export function resetConversationForTests(store: ConversationStore | null = null): void {
  shared = store;
}
