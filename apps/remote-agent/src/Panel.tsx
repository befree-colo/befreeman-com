import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import type { EventBus } from '@befreeman/mfe-contract';
import { Conversation } from './Conversation';
import type { ConversationStore } from './store';

/** The `/ask` route: there the page is the conversation, and the panel steps aside. */
export const ASK_PATH = '/ask';

export const LAUNCHER_LABEL = 'Ask about my career';

const LAUNCHER_CLASS =
  'fixed bottom-4 right-4 z-30 inline-flex items-center gap-2 rounded-pill bg-accent px-5 py-3 font-display font-semibold text-accent-ink no-underline shadow-lg';

/**
 * The server-rendered launcher's whole stylesheet. The `panel` fragment is on every page, so it carries these few
 * rules inline instead of linking this remote's stylesheet; once mounted, the remote adopts its own CSS. The values
 * match `LAUNCHER_CLASS`, from the design system's variables the page defines.
 */
export const LAUNCHER_CSS =
  '.bf-launcher{position:fixed;right:1rem;bottom:1rem;z-index:30;display:inline-flex;align-items:center;gap:.5rem;' +
  'padding:.75rem 1.25rem;border-radius:var(--radius-pill,999px);background:var(--bf-accent);color:var(--bf-accent-ink);' +
  'font-family:var(--font-display,inherit);font-weight:600;line-height:1.5;text-decoration:none;' +
  'box-shadow:0 10px 15px -3px rgb(0 0 0/.1),0 4px 6px -4px rgb(0 0 0/.1)}' +
  '.bf-launcher:focus-visible{outline:2px solid var(--bf-focus,currentColor);outline-offset:2px}' +
  ":host([data-state='loading']) .bf-launcher{cursor:progress;opacity:.8}";

/** The launcher as plain HTML: the `panel` view's server render, a link to `/ask` until the remote takes over. */
export function LauncherLink() {
  return (
    <a className="bf-launcher" href={ASK_PATH} data-agent-launcher>
      <span aria-hidden="true">✦</span> {LAUNCHER_LABEL}
    </a>
  );
}

export interface PanelProps {
  store: ConversationStore;
  bus: EventBus;
  /** The path at mount time; route changes arrive on the bus. */
  initialPath: string;
}

/**
 * The site-wide agent: a launcher, and a non-modal dialog beside the page (full screen under 640px). It stays
 * mounted across navigation, so the conversation and its open state survive.
 */
export function Panel({ store, bus, initialPath }: PanelProps) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [path, setPath] = useState(initialPath);
  const launcher = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const ids = { dialog: useId(), title: useId() };
  const onAsk = path === ASK_PATH;

  useEffect(() => bus.subscribe('route:changed', (r) => setPath(r.path)), [bus]);

  // Read the agent's state each time the panel opens, so "off" or "resting" shows before anything is typed.
  useEffect(() => {
    if (snap.open) void store.refreshStatus();
  }, [snap.open, store]);

  useEffect(() => {
    if (onAsk && snap.open) store.setOpen(false);
  }, [onAsk, snap.open, store]);

  if (onAsk) return null;

  const close = () => {
    store.setOpen(false);
    launcher.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };

  return (
    <>
      <button
        ref={launcher}
        type="button"
        className={LAUNCHER_CLASS}
        aria-haspopup="dialog"
        aria-expanded={snap.open}
        aria-controls={ids.dialog}
        data-agent-launcher
        onClick={() => (snap.open ? close() : store.setOpen(true))}
      >
        <span aria-hidden="true">✦</span> {LAUNCHER_LABEL}
      </button>
      {snap.open ? (
        <div
          id={ids.dialog}
          role="dialog"
          aria-modal="false"
          aria-labelledby={ids.title}
          className="fixed inset-0 z-40 flex flex-col gap-3 bg-surface p-4 text-ink shadow-xl sm:inset-auto sm:bottom-20 sm:right-4 sm:h-[min(40rem,calc(100vh-7rem))] sm:w-[26rem] sm:rounded-lg sm:ring-1 sm:ring-border"
          data-testid="agent-panel"
          onKeyDown={onKeyDown}
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id={ids.title} className="font-display text-lg font-bold">
              {LAUNCHER_LABEL}
            </h2>
            <button
              type="button"
              className="rounded-pill px-3 py-1 text-sm ring-1 ring-border hover:ring-accent"
              onClick={close}
            >
              Close<span className="sr-only"> the career agent</span>
            </button>
          </div>
          <Conversation store={store} bus={bus} autoFocus inputRef={field} />
        </div>
      ) : null}
    </>
  );
}
