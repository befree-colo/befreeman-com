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
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not load')));
    script.onerror = () => {
      loading = null;
      reject(new Error('Turnstile did not load'));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Run a Turnstile check in `container` and resolve with its token. The widget stays invisible unless Cloudflare
 * wants the visitor to interact with it.
 */
export async function runHumanCheck(container: HTMLElement, sitekey: string): Promise<string> {
  const turnstile = await load();
  return new Promise<string>((resolve, reject) => {
    const id = turnstile.render(container, {
      sitekey,
      action: 'agent-session',
      appearance: 'interaction-only',
      callback(token) {
        resolve(token);
        // The token is single use; remove the widget once it has one.
        queueMicrotask(() => turnstile.remove(id));
      },
      'error-callback'() {
        turnstile.remove(id);
        reject(new Error('human check failed'));
      },
      'expired-callback'() {
        turnstile.remove(id);
        reject(new Error('human check expired'));
      },
    });
  });
}
