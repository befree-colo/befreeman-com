import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent, KeyboardEvent, MouseEvent, RefObject } from 'react';
import type { EventBus } from '@befreeman/mfe-contract';
import type { AgentError, Citation } from './api';
import { MAX_QUESTION } from './store';
import type { ConversationStore, Turn } from './store';
import { runHumanCheck } from './turnstile';

/** The privacy notice the spec requires before the first question. */
export const PRIVACY_NOTICE =
  "Your questions go to an AI provider to answer them. They're stored without your IP address for up to 30 days to improve the agent. Please don't include personal information.";

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** A local time such as "5:00 PM" for a resting agent's return. */
function timeOf(iso: string | undefined): string {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : 'tomorrow';
}

export function ContactPath({ lead = 'You can also reach me directly' }: { lead?: string }) {
  return (
    <p className="text-sm text-ink-muted">
      {lead} through the{' '}
      <a className="font-semibold text-accent" href="#contact">
        contact section
      </a>
      .
    </p>
  );
}

/**
 * Follow a citation inside the site: ask the shell to navigate, then focus the entity once the new page's remote
 * has mounted (`remote:mounted`), however long its loading takes. Gives up after 10 seconds.
 */
export function followCitation(bus: EventBus, c: Citation, win: Window = window): void {
  const target = new URL(c.url, win.location.href);
  const focus = () => bus.publish('entity:focus', c.entity);
  if (target.pathname === win.location.pathname) {
    bus.publish('nav:request', { path: c.url });
    focus();
    return;
  }
  let arrived = false;
  const offMounted = bus.subscribe('remote:mounted', ({ view }) => {
    if (!arrived || view !== 'page') return;
    stop();
    focus();
  });
  const offRoute = bus.subscribe('route:changed', ({ path }) => {
    if (path === target.pathname) arrived = true;
  });
  const stop = () => {
    offMounted();
    offRoute();
  };
  win.setTimeout(stop, 10_000);
  bus.publish('nav:request', { path: c.url });
}

function Citations({ citations, bus }: { citations: Citation[]; bus: EventBus }) {
  if (!citations.length) return null;
  const onClick = (c: Citation) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    followCitation(bus, c);
  };
  return (
    <ul className="mt-2 flex flex-wrap gap-2" aria-label="Sources">
      {citations.map((c) => (
        <li key={`${c.entity.type}:${c.entity.id}`}>
          <a
            className="inline-flex rounded-pill bg-surface px-3 py-1 text-xs font-semibold text-ink no-underline ring-1 ring-border hover:ring-accent"
            href={c.url}
            data-citation={`${c.entity.type}:${c.entity.id}`}
            onClick={onClick(c)}
          >
            {c.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

function Message({ turn, bus, reduced }: { turn: Turn; bus: EventBus; reduced: boolean }) {
  if (turn.role === 'user') {
    return (
      <li className="ml-8 self-end rounded-lg bg-accent px-4 py-2 text-accent-ink" data-role="user">
        <span className="sr-only">You: </span>
        <span className="whitespace-pre-line">{turn.text}</span>
      </li>
    );
  }
  // With reduced motion the answer appears whole, when complete.
  const visible = turn.done || !reduced ? turn.text : '';
  return (
    <li
      className="mr-8 rounded-lg bg-surface-raised px-4 py-2 ring-1 ring-border"
      data-role="assistant"
      aria-busy={!turn.done}
    >
      <span className="sr-only">Agent: </span>
      {visible ? (
        <span className="whitespace-pre-line">{visible}</span>
      ) : (
        <span className="text-ink-muted">Thinking…</span>
      )}
      {turn.done ? <Citations citations={turn.citations} bus={bus} /> : null}
    </li>
  );
}

function Notice({
  error,
  onRetry,
  onReset,
}: {
  error: AgentError;
  onRetry: () => void;
  onReset: () => void;
}) {
  const retry = (
    <button
      type="button"
      className="mt-2 rounded-pill bg-accent px-4 py-1.5 text-sm font-semibold text-accent-ink"
      onClick={onRetry}
    >
      Try again
    </button>
  );
  let body;
  switch (error.code) {
    case 'rate-limited':
      body = <p>That's a lot of questions at once. Please wait a minute, then ask again.</p>;
      break;
    case 'conversation-full':
      body = (
        <>
          <p>This conversation is full.</p>
          <button
            type="button"
            className="mt-2 rounded-pill bg-accent px-4 py-1.5 text-sm font-semibold text-accent-ink"
            onClick={onReset}
          >
            Start a new conversation
          </button>
        </>
      );
      break;
    case 'too-long':
      body = <p>Questions can be up to {MAX_QUESTION} characters. Please shorten yours.</p>;
      break;
    case 'resting':
      body = (
        <>
          <p>The agent is resting until {timeOf(error.detail.until)}.</p>
          <ContactPath />
        </>
      );
      break;
    case 'off':
      body = (
        <>
          <p>The agent is unavailable right now.</p>
          <ContactPath />
        </>
      );
      break;
    case 'human-check-failed':
      body = (
        <>
          <p>The check that you're a person didn't pass.</p>
          {retry}
        </>
      );
      break;
    default:
      body = (
        <>
          <p>Sorry, the answer failed.</p>
          {retry}
        </>
      );
  }
  return (
    <div
      className="rounded-lg bg-surface-sunken px-4 py-3 text-sm ring-1 ring-border"
      role="alert"
      data-error={error.code}
    >
      {body}
    </div>
  );
}

export interface ConversationProps {
  store: ConversationStore;
  bus: EventBus;
  /** Focus the question field when this becomes true. */
  autoFocus?: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}

/** The conversation, its states and the question field: the body of the panel and of the `/ask` page. */
export function Conversation({ store, bus, autoFocus = false, inputRef }: ConversationProps) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [question, setQuestion] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const field = inputRef ?? ownRef;
  const checkRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const announced = useRef(new Set<number>(snap.turns.map((t) => t.id)));
  const ids = { field: useId(), count: useId(), notice: useId() };
  const reduced = prefersReducedMotion();

  // On the first activation the shell keeps the remote hidden until it swaps out the server's launcher, and a
  // hidden field can't take focus: focus it again once it is laid out.
  useEffect(() => {
    const el = field.current;
    if (!autoFocus || !el) return;
    el.focus();
    if (
      (el.getRootNode() as Document | ShadowRoot).activeElement === el ||
      typeof ResizeObserver === 'undefined'
    )
      return;
    const observer = new ResizeObserver(() => {
      if (!el.getClientRects().length) return;
      observer.disconnect();
      el.focus();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [autoFocus, field]);

  // Announce each answer once, when it is complete (the streaming text itself is not live).
  useEffect(() => {
    for (const t of snap.turns) {
      if (t.role === 'assistant' && t.done && !announced.current.has(t.id)) {
        announced.current.add(t.id);
        setAnnouncement(t.text);
      }
    }
    const last = listRef.current?.lastElementChild;
    if (last && typeof last.scrollIntoView === 'function') last.scrollIntoView({ block: 'nearest' });
  }, [snap.turns]);

  const humanCheck = async () => {
    const key = snap.status?.turnstileSiteKey ?? (await store.refreshStatus()).turnstileSiteKey;
    if (!key || !checkRef.current) throw new Error('no human check available');
    return runHumanCheck(checkRef.current, key);
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const q = question.trim();
    if (!q || snap.busy) return;
    if (q.length <= MAX_QUESTION) setQuestion('');
    void store.ask(q, humanCheck);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  };

  const state = snap.status?.state;
  const unavailable = state === 'off' || state === 'resting';
  const left = MAX_QUESTION - question.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="conversation">
      {snap.turns.length === 0 ? (
        <p
          id={ids.notice}
          className="rounded-lg bg-surface-sunken px-4 py-3 text-sm text-ink-muted ring-1 ring-border"
          data-testid="privacy-notice"
        >
          {PRIVACY_NOTICE}
        </p>
      ) : null}
      <ol
        ref={listRef}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto"
        aria-live="off"
        aria-label="Conversation"
      >
        {snap.turns.map((t) => (
          <Message key={t.id} turn={t} bus={bus} reduced={reduced} />
        ))}
      </ol>
      <p className="sr-only" role="status" aria-live="polite" data-testid="announcer">
        {announcement}
      </p>
      {state === 'off' ? (
        <div className="rounded-lg bg-surface-sunken px-4 py-3 text-sm ring-1 ring-border" data-state="off">
          <p>The agent is unavailable right now.</p>
          <ContactPath />
        </div>
      ) : state === 'resting' ? (
        <div
          className="rounded-lg bg-surface-sunken px-4 py-3 text-sm ring-1 ring-border"
          data-state="resting"
        >
          <p>The agent is resting until {timeOf(snap.status?.until)}.</p>
          <ContactPath />
        </div>
      ) : snap.error ? (
        <Notice
          error={snap.error}
          onRetry={() => {
            if (snap.failedQuestion) void store.ask(snap.failedQuestion, humanCheck);
          }}
          onReset={() => store.reset()}
        />
      ) : null}
      <div ref={checkRef} data-testid="human-check" />
      <form
        className="flex flex-col gap-2"
        onSubmit={submit}
        aria-describedby={snap.turns.length === 0 ? ids.notice : undefined}
      >
        <label htmlFor={ids.field} className="text-sm font-semibold">
          Your question
        </label>
        <textarea
          id={ids.field}
          ref={field}
          className="min-h-20 w-full resize-none rounded-lg bg-surface px-3 py-2 text-ink ring-1 ring-border focus:outline-none focus:ring-2 focus:ring-accent"
          value={question}
          maxLength={MAX_QUESTION + 100}
          aria-describedby={ids.count}
          aria-invalid={left < 0}
          disabled={unavailable}
          placeholder="Ask about roles, projects, skills or patents"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="flex items-center justify-between gap-3">
          <span
            id={ids.count}
            className={`text-xs ${left < 0 ? 'font-semibold text-accent' : 'text-ink-muted'}`}
            data-testid="counter"
          >
            {left < 0 ? `${-left} characters over the ${MAX_QUESTION} limit` : `${left} characters left`}
          </span>
          <button
            type="submit"
            className="rounded-pill bg-accent px-5 py-2 font-semibold text-accent-ink disabled:opacity-60"
            disabled={snap.busy || unavailable || !question.trim() || left < 0}
          >
            {snap.busy ? 'Answering…' : 'Ask'}
          </button>
        </div>
      </form>
    </div>
  );
}
