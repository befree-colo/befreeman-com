/** Cloudflare Turnstile, loaded only when a session is needed (never on pages where nobody asks a question). */
export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      appearance?: 'always' | 'execute' | 'interaction-only';
      callback(token: string): void;
      'error-callback'?(): void;
      'expired-callback'?(): void;
      'timeout-callback'?(): void;
      'unsupported-callback'?(): void;
    },
  ): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function load(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT;
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not load'));
    script.onerror = () => {
      loading = null;
      reject(new Error('Turnstile did not load'));
    };
    document.head.append(script);
  });
  return loading;
}

/** How long a check may take, the script's loading and any challenge included, before it counts as failed. */
export const HUMAN_CHECK_DEADLINE_MS = 120_000;

/**
 * Run a Turnstile check in `container` and resolve with its token. The widget stays invisible unless Cloudflare
 * wants the visitor to interact with it. It settles once, whatever happens: a token, an error, an expired token, a
 * challenge left unsolved, a browser Turnstile doesn't support, or the deadline.
 */
export function runHumanCheck(
  container: HTMLElement,
  sitekey: string,
  deadlineMs = HUMAN_CHECK_DEADLINE_MS,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let id: string | null = null;
    let settled = false;
    const finish = (outcome: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      outcome();
      // The token is single use, and a failed widget is no use either: remove it once settled.
      const widget = id;
      if (widget !== null) queueMicrotask(() => window.turnstile?.remove(widget));
    };
    const fail = (message: string) => () => finish(() => reject(new Error(message)));
    const timer = setTimeout(fail('human check timed out'), deadlineMs);
    load().then(
      (turnstile) => {
        if (settled) return;
        id = turnstile.render(container, {
          sitekey,
          action: 'agent-session',
          appearance: 'interaction-only',
          callback: (token) => finish(() => resolve(token)),
          'error-callback': fail('human check failed'),
          'expired-callback': fail('human check expired'),
          'timeout-callback': fail('human check timed out'),
          'unsupported-callback': fail('human check unsupported'),
        });
      },
      (error: unknown) => finish(() => reject(error instanceof Error ? error : new Error(String(error)))),
    );
  });
}
