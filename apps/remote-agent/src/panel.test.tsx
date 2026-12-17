import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBus } from '@befreeman/mfe-contract';
import type { MountedRemote } from '@befreeman/mfe-contract/testing';
import type { CareerContentBundle } from '@befreeman/content';
import { PRIVACY_NOTICE } from './Conversation';
import { resetConversationForTests } from './store';
import { fakeApi, mountAt, settle, sseBody, text } from '../test/harness';
import type { FakeApi } from '../test/harness';
import { setReducedMotion } from '../test/setup';

let api: FakeApi;
const mounted: MountedRemote<CareerContentBundle>[] = [];

beforeEach(() => {
  sessionStorage.clear();
  resetConversationForTests();
  setReducedMotion(false);
  api = fakeApi();
});
afterEach(async () => {
  for (const m of mounted.splice(0)) await act(async () => m.instance.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(path = '/timeline') {
  const m = await mountAt(path, { activated: true });
  mounted.push(m);
  await settle();
  return m;
}

const $ = (m: MountedRemote<CareerContentBundle>, selector: string) =>
  m.el.querySelector<HTMLElement>(selector);
const panel = (m: MountedRemote<CareerContentBundle>) => $(m, '[data-testid="agent-panel"]');
const field = (m: MountedRemote<CareerContentBundle>) => $(m, 'textarea') as HTMLTextAreaElement;

/** Type into the question field the way React sees it. */
function type(m: MountedRemote<CareerContentBundle>, value: string) {
  const el = field(m);
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

async function ask(m: MountedRemote<CareerContentBundle>, question: string) {
  await act(async () => type(m, question));
  await act(async () =>
    $(m, 'form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
  );
  await settle();
}

const cite = {
  entity: { type: 'achievement', id: 'vue-3-migration' },
  title: 'Vue 3 migration',
  url: '/achievements/vue-3-migration',
};

describe('agent panel', () => {
  it('opens on activation as a non-modal dialog, with focus in the question field', async () => {
    const m = await open();
    const dialog = panel(m)!;
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('false');
    expect(m.root.activeElement).toBe(field(m));
    expect($(m, '[data-agent-launcher]')!.getAttribute('aria-expanded')).toBe('true');
  });

  it('stays closed when mounted without activation', async () => {
    const m = await mountAt('/timeline');
    mounted.push(m);
    expect(panel(m)).toBeNull();
    expect($(m, '[data-agent-launcher]')!.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the privacy notice before the first question', async () => {
    const m = await open();
    expect(text($(m, '[data-testid="privacy-notice"]'))).toBe(PRIVACY_NOTICE);
    expect(PRIVACY_NOTICE).toMatch(/AI provider/);
    expect(PRIVACY_NOTICE).toMatch(/without your IP address for up to 30 days/);
    expect(PRIVACY_NOTICE).toMatch(/personal information/);
    await ask(m, 'Hi');
    expect($(m, '[data-testid="privacy-notice"]')).toBeNull();
  });

  it('Escape closes it and returns focus to the launcher', async () => {
    const m = await open();
    await act(async () =>
      field(m).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    );
    expect(panel(m)).toBeNull();
    expect(m.root.activeElement).toBe($(m, '[data-agent-launcher]'));
  });

  it('counts down to 500 characters and refuses a longer question before sending it', async () => {
    const m = await open();
    await act(async () => type(m, 'x'.repeat(120)));
    expect(text($(m, '[data-testid="counter"]'))).toBe('380 characters left');
    await act(async () => type(m, 'x'.repeat(503)));
    expect(text($(m, '[data-testid="counter"]'))).toBe('3 characters over the 500 limit');
    expect(($(m, 'button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    expect(api.requests.filter((r) => r.path === '/api/agent/chat')).toEqual([]);
  });

  it('streams an answer as plain text, even when the model writes markup', async () => {
    api.chats.push({
      sse: sseBody([
        ['delta', { text: '<img src=x onerror=alert(1)> and ' }],
        ['delta', { text: '[a link](https://evil.example) ![pic](https://evil.example/p.png)' }],
        ['citation', cite],
        ['done', { outcome: 'answered' }],
      ]),
    });
    const m = await open();
    await ask(m, 'Hi');
    const answer = $(m, '[data-role="assistant"]')!;
    expect(answer.querySelector('img')).toBeNull();
    expect(text(answer)).toContain(
      '<img src=x onerror=alert(1)> and [a link](https://evil.example) ![pic](https://evil.example/p.png)',
    );
    // The only link is the checked citation.
    expect([...answer.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/achievements/vue-3-migration',
    ]);
  });

  it('announces each answer once, when complete', async () => {
    api.chats.push({
      sse: sseBody([
        ['delta', { text: 'First ' }],
        ['delta', { text: 'answer.' }],
        ['done', { outcome: 'answered' }],
      ]),
    });
    const m = await open();
    const announcer = $(m, '[data-testid="announcer"]')!;
    expect(announcer.getAttribute('aria-live')).toBe('polite');
    expect($(m, 'ol')!.getAttribute('aria-live')).toBe('off');
    await ask(m, 'Hi');
    expect(text(announcer)).toBe('First answer.');
    await act(async () => type(m, 'draft'));
    expect(text(announcer)).toBe('First answer.');
  });

  it('shows "off" with the contact path, and disables the question field', async () => {
    api.status = { state: 'off', turnstileSiteKey: null };
    const m = await open();
    expect(text($(m, '[data-state="off"]'))).toMatch(/unavailable right now.*contact section/);
    expect($(m, '[data-state="off"] a[href="#contact"]')).not.toBeNull();
    expect(field(m).disabled).toBe(true);
  });

  it('shows "resting" with when it is back, and the contact path', async () => {
    api.status = { state: 'resting', until: '2026-12-14T00:00:00.000Z', turnstileSiteKey: 'k' };
    const m = await open();
    const until = new Date('2026-12-14T00:00:00.000Z').toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
    expect(text($(m, '[data-state="resting"]'))).toContain(`resting until ${until}`);
    expect($(m, '[data-state="resting"] a[href="#contact"]')).not.toBeNull();
  });

  it('says to wait a minute when rate limited', async () => {
    api.chats.push({ status: 429, error: { error: 'rate-limited', retryAfter: 60 } });
    const m = await open();
    await ask(m, 'Hi');
    expect(text($(m, '[data-error="rate-limited"]'))).toMatch(/wait a minute/);
  });

  it('offers a new conversation when this one is full', async () => {
    api.chats.push({ status: 429, error: { error: 'conversation-full', max: 20 } });
    const m = await open();
    await ask(m, 'Hi');
    const button = [...m.el.querySelectorAll('button')].find((b) => text(b) === 'Start a new conversation')!;
    await act(async () => button.click());
    await ask(m, 'Fresh start');
    expect(api.sessions).toBe(2);
    expect(text($(m, '[data-role="assistant"]'))).toContain('ok');
  });

  it('shows a failed answer with "Try again", which asks the same question', async () => {
    api.chats.push({ sse: sseBody([['error', { error: 'provider-error' }]]) });
    const m = await open();
    await ask(m, 'Will this work?');
    expect(text($(m, '[data-error="provider-error"]'))).toMatch(/answer failed/);
    const retry = [...m.el.querySelectorAll('button')].find((b) => text(b) === 'Try again')!;
    await act(async () => retry.click());
    await settle();
    expect([...m.el.querySelectorAll('[data-role]')].map((li) => text(li))).toEqual([
      'You: Will this work?',
      'Agent: ok',
    ]);
  });

  it('shows loading while an answer is on its way', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const original = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === '/api/agent/chat') await gate;
        return original(input, init);
      }),
    );
    const m = await open();
    await act(async () => type(m, 'Slow?'));
    await act(async () =>
      $(m, 'form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    );
    expect(text($(m, 'button[type="submit"]'))).toBe('Answering…');
    release();
    await settle();
    expect(text($(m, 'button[type="submit"]'))).toBe('Ask');
  });

  it('loads Turnstile only when a session is needed', async () => {
    delete window.turnstile;
    const appended = vi.spyOn(document.head, 'append');
    const m = await open();
    expect(appended).not.toHaveBeenCalled();
    await act(async () => type(m, 'Hi'));
    await act(async () =>
      $(m, 'form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    );
    await settle();
    const script = appended.mock.calls
      .flat()
      .find((n): n is HTMLScriptElement => n instanceof HTMLScriptElement);
    expect(script?.src).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
  });
});

describe('citations', () => {
  it('navigate in the site, focus the entity, and keep the panel open', async () => {
    api.chats.push({
      sse: sseBody([
        ['delta', { text: 'Vue 3.' }],
        ['citation', cite],
        ['done', { outcome: 'answered' }],
      ]),
    });
    const m = await open('/timeline');
    await ask(m, 'Hi');
    vi.useFakeTimers({ toFake: ['setTimeout'] });

    const seen: unknown[] = [];
    const offNav = getBus().subscribe('nav:request', (p) => seen.push(['nav', p]));
    const offFocus = getBus().subscribe('entity:focus', (p) => seen.push(['focus', p]));
    const link = $(m, '[data-citation="achievement:vue-3-migration"]') as HTMLAnchorElement;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    await act(async () => link.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(true);
    expect(seen).toEqual([['nav', { path: '/achievements/vue-3-migration' }]]);
    // The shell navigates and announces the route; the focus follows once the page's remote is there, however slow.
    const shell = getBus('shell');
    await act(
      async () => void shell.publish('remote:mounted', { name: 'timeline', version: '2', view: 'page' }),
    );
    await act(
      async () =>
        void shell.publish('route:changed', {
          path: '/achievements/vue-3-migration',
          subPath: 'vue-3-migration',
          owner: 'achievements',
        }),
    );
    await act(
      async () => void shell.publish('remote:mounted', { name: 'agent', version: '5', view: 'panel' }),
    );
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(seen).toHaveLength(1);
    await act(
      async () => void shell.publish('remote:mounted', { name: 'achievements', version: '1', view: 'page' }),
    );
    await act(
      async () => void shell.publish('remote:mounted', { name: 'achievements', version: '1', view: 'page' }),
    );
    expect(seen.slice(1)).toEqual([['focus', { type: 'achievement', id: 'vue-3-migration' }]]);
    expect(panel(m)).not.toBeNull();
    offNav();
    offFocus();
  });
});

describe('the /ask page', () => {
  it('shares the conversation with the panel, and hides the launcher there', async () => {
    const m = await open('/timeline');
    await ask(m, 'Shared?');
    const page = await mountAt('/ask', { view: 'page' });
    mounted.push(page);
    await settle();
    expect(text(page.el.querySelector('h1'))).toBe('Ask about my career');
    expect([...page.el.querySelectorAll('[data-role]')].map((li) => text(li))).toEqual([
      'You: Shared?',
      'Agent: ok',
    ]);
    await act(
      async () =>
        void getBus('shell').publish('route:changed', { path: '/ask', subPath: '', owner: 'agent' }),
    );
    expect($(m, '[data-agent-launcher]')).toBeNull();
    expect(panel(m)).toBeNull();
    await act(
      async () =>
        void getBus('shell').publish('route:changed', { path: '/skills', subPath: '', owner: 'skills' }),
    );
    expect($(m, '[data-agent-launcher]')).not.toBeNull();
  });
});

describe('reduced motion', () => {
  it('shows each answer when complete instead of streaming it', async () => {
    setReducedMotion(true);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const encoder = new TextEncoder();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const path = String(input);
        if (path === '/api/agent/status') return Response.json({ state: 'available', turnstileSiteKey: 'k' });
        if (path === '/api/agent/session')
          return Response.json({ token: 't', expiresAt: new Date(Date.now() + 7_200_000).toISOString() });
        return new Response(
          new ReadableStream({
            async start(c) {
              c.enqueue(encoder.encode(sseBody([['delta', { text: 'Partial answer' }]])));
              await gate;
              c.enqueue(
                encoder.encode(
                  sseBody([
                    ['delta', { text: ', finished.' }],
                    ['done', { outcome: 'answered' }],
                  ]),
                ),
              );
              c.close();
            },
          }),
        );
      }),
    );
    const m = await open();
    await act(async () => type(m, 'Hi'));
    await act(async () =>
      $(m, 'form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    );
    await settle();
    expect(text($(m, '[data-role="assistant"]'))).toBe('Agent: Thinking…');
    release();
    await settle();
    expect(text($(m, '[data-role="assistant"]'))).toBe('Agent: Partial answer, finished.');
  });

  it('streams when motion is allowed', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const encoder = new TextEncoder();
    const original = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) !== '/api/agent/chat') return original(input, init);
        return new Response(
          new ReadableStream({
            async start(c) {
              c.enqueue(encoder.encode(sseBody([['delta', { text: 'Partial answer' }]])));
              await gate;
              c.enqueue(encoder.encode(sseBody([['done', { outcome: 'answered' }]])));
              c.close();
            },
          }),
        );
      }),
    );
    const m = await open();
    await act(async () => type(m, 'Hi'));
    await act(async () =>
      $(m, 'form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    );
    await settle();
    expect(text($(m, '[data-role="assistant"]'))).toBe('Agent: Partial answer');
    release();
    await settle();
  });
});
