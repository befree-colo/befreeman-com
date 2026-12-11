import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBus } from '@befreeman/mfe-contract';
import type { DeploymentManifest, Mount, RemoteContext } from '@befreeman/mfe-contract';
import type { CareerContentBundle } from '@befreeman/content';
import { matchRoute } from '@befreeman/page-templates';
import type { RemoteLoader } from './federation';
import { MountManager, insertFragment } from './mounts';

const manifest: DeploymentManifest = {
  v: 1,
  content: { version: 'c', url: '/content/c.json' },
  ui: { version: 'u', entry: '/ui/u/ui.js' },
  remotes: {
    achievements: { version: '1.0.0-a', entry: '/remotes/achievements/a/remoteEntry.js', type: 'module', scope: 'bf_achievements', framework: 'angular' },
    timeline: { version: '2.0.0-t', entry: '/remotes/timeline/t/remoteEntry.js', type: 'module', scope: 'bf_timeline', framework: 'vue' },
    skills: { version: '3.0.0-s', entry: '/remotes/skills/s/remoteEntry.js', type: 'script', scope: 'bf_skills', framework: 'react' },
    patents: { version: '4.0.0-p', entry: '/remotes/patents/p/remoteEntry.js', type: 'module', scope: 'bf_patents', framework: 'svelte' },
  },
};
const content = { version: 'c' } as unknown as CareerContentBundle;

function page(slots: string[]) {
  document.body.innerHTML = `<main>${slots
    .map((s) => `<div data-slot="${s}"><div data-prerendered><p>static ${s}</p></div></div>`)
    .join('')}</main>`;
  return document.querySelector('main')!;
}

const okMount = (label: string, unmount = vi.fn(async () => undefined)): Mount => async (el, ctx) => {
  el.innerHTML = `<p data-live>${label}:${ctx.route.subPath}:${ctx.meta.framework}@${ctx.meta.version}</p>`;
  return { unmount };
};

function loaderOf(impls: Record<string, () => Promise<{ mount: Mount }>>): RemoteLoader {
  return { load: (name) => (impls[name] ? impls[name]() : Promise.reject(new Error('no impl'))) };
}

let errors: unknown[];
let offErrors: () => void;
beforeEach(() => {
  errors = [];
  offErrors = getBus().subscribe('remote:error', (p) => errors.push(p));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  offErrors();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function manager(loader: RemoteLoader, extra: Partial<ConstructorParameters<typeof MountManager>[0]> = {}) {
  return new MountManager({ manifest, loader, content: async () => content, bus: getBus('shell'), theme: () => 'dark', timeoutMs: 200, stylesReady: async () => undefined, ...extra });
}

describe('MountManager', () => {
  it('mounts a remote inside its own shadow root and hides the static fallback', async () => {
    const main = page(['achievements']);
    const m = manager(loaderOf({ achievements: async () => ({ mount: okMount('A') }) }));
    await Promise.all(m.mountRoute(matchRoute('/achievements/cloud'), main, { lazy: false }));
    const slot = main.querySelector<HTMLElement>('[data-slot]')!;
    const host = slot.querySelector<HTMLElement>('.bf-remote-host')!;
    expect(host.shadowRoot).not.toBeNull();
    expect(host.shadowRoot!.querySelector('[data-live]')?.textContent).toBe('A:cloud:angular@1.0.0-a');
    expect(slot.querySelector('[data-live]')).toBeNull(); // isolated: not in light DOM
    expect(slot.querySelector<HTMLElement>('[data-prerendered]')!.hidden).toBe(true);
    expect(slot.dataset['remoteState']).toBe('mounted');
    expect(m.statuses.get('achievements')).toMatchObject({ state: 'mounted', version: '1.0.0-a', framework: 'angular' });
  });

  it('keeps the static content and shows a notice when the entry fails to load', async () => {
    const main = page(['timeline']);
    const m = manager(loaderOf({ timeline: () => Promise.reject(new Error('404 remoteEntry.js')) }));
    await Promise.all(m.mountRoute(matchRoute('/timeline'), main, { lazy: false }));
    const slot = main.querySelector<HTMLElement>('[data-slot]')!;
    expect(slot.querySelector('.bf-remote-host')).toBeNull();
    expect(slot.querySelector<HTMLElement>('[data-prerendered]')!.hidden).toBe(false);
    expect(slot.querySelector('.bf-remote-notice')?.getAttribute('role')).toBe('status');
    expect(slot.dataset['remoteState']).toBe('failed');
    expect(errors).toEqual([{ name: 'timeline', version: '2.0.0-t', phase: 'load', message: '404 remoteEntry.js' }]);
  });

  it('restores the static content when a remote throws during mount', async () => {
    const main = page(['skills']);
    const throwing: Mount = async (el) => {
      el.innerHTML = '<p>half-rendered</p>';
      throw new Error('boom');
    };
    const m = manager(loaderOf({ skills: async () => ({ mount: throwing }) }));
    await Promise.all(m.mountRoute(matchRoute('/skills'), main, { lazy: false }));
    const slot = main.querySelector<HTMLElement>('[data-slot]')!;
    expect(slot.querySelector('.bf-remote-host')).toBeNull();
    expect(slot.textContent).toContain('static skills');
    expect(slot.textContent).not.toContain('half-rendered');
    expect(errors).toEqual([{ name: 'skills', version: '3.0.0-s', phase: 'mount', message: 'boom' }]);
  });

  it('falls back when a remote does not respond within the timeout', async () => {
    const main = page(['timeline']);
    const m = manager(loaderOf({ timeline: () => new Promise(() => undefined) }), { timeoutMs: 30 });
    await Promise.all(m.mountRoute(matchRoute('/timeline'), main, { lazy: false }));
    expect(m.statuses.get('timeline')?.state).toBe('failed');
    expect(m.statuses.get('timeline')?.error).toMatch(/timed out after 30ms/);
    expect(main.querySelector('.bf-remote-notice')).not.toBeNull();
  });

  it('one failing remote does not stop the others', async () => {
    const main = page(['achievements', 'timeline', 'skills']);
    const m = manager(
      loaderOf({
        achievements: async () => ({ mount: okMount('A') }),
        timeline: () => Promise.reject(new Error('down')),
        skills: async () => ({ mount: okMount('S') }),
      }),
    );
    await Promise.all(m.mountRoute(matchRoute('/'), main, { lazy: false }));
    expect([...m.statuses.values()].map((s) => [s.name, s.state])).toEqual([
      ['achievements', 'mounted'],
      ['timeline', 'failed'],
      ['skills', 'mounted'],
    ]);
  });

  it('mounts lazily when the slot approaches the viewport', async () => {
    let trigger: (entries: Partial<IntersectionObserverEntry>[]) => void = () => undefined;
    const observed: Element[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: (entries: Partial<IntersectionObserverEntry>[]) => void) {
          trigger = cb;
        }
        observe(el: Element) {
          observed.push(el);
        }
        unobserve() {
          // not needed by these tests
        }
        disconnect() {
          // not needed by these tests
        }
      },
    );
    const load = vi.fn(async () => ({ mount: okMount('S') }));
    const main = page(['skills']);
    const m = manager({ load });
    const pending = m.mountRoute(matchRoute('/'), main, { lazy: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(load).not.toHaveBeenCalled();
    expect(m.statuses.get('skills')?.state).toBe('pending');
    trigger([{ isIntersecting: true, target: observed[0]! }]);
    await Promise.all(pending);
    expect(load).toHaveBeenCalledOnce();
    expect(m.statuses.get('skills')?.state).toBe('mounted');
  });

  it('unmountAll unmounts remotes and removes their hosts', async () => {
    const unmount = vi.fn(async () => undefined);
    const main = page(['skills']);
    const m = manager(loaderOf({ skills: async () => ({ mount: okMount('S', unmount) }) }));
    await Promise.all(m.mountRoute(matchRoute('/skills'), main, { lazy: false }));
    await m.unmountAll();
    expect(unmount).toHaveBeenCalledOnce();
    expect(main.querySelector('.bf-remote-host')).toBeNull();
  });

  it('a remote that finishes mounting after navigation away is unmounted immediately', async () => {
    let resolveLoad: (v: { mount: Mount }) => void = () => undefined;
    const unmount = vi.fn(async () => undefined);
    const main = page(['skills']);
    const m = manager({ load: () => new Promise((r) => (resolveLoad = r)) });
    const pending = m.mountRoute(matchRoute('/skills'), main, { lazy: false });
    await m.unmountAll();
    resolveLoad({ mount: okMount('S', unmount) });
    await Promise.all(pending);
    expect(main.querySelector('.bf-remote-host')).toBeNull();
  });

  it('does not mount remotes when the shared ui components are unavailable', async () => {
    const load = vi.fn();
    const main = page(['skills']);
    const m = manager({ load }, { ui: () => Promise.reject(new Error('404 ui.js')) });
    await Promise.all(m.mountRoute(matchRoute('/skills'), main, { lazy: false }));
    expect(load).not.toHaveBeenCalled();
    expect(m.statuses.get('skills')?.state).toBe('failed');
    expect(main.querySelector<HTMLElement>('[data-prerendered]')!.hidden).toBe(false);
  });

  it('keeps the static content when the career content cannot be loaded', async () => {
    const main = page(['timeline']);
    const mount = vi.fn(okMount('T'));
    const m = manager(loaderOf({ timeline: async () => ({ mount }) }), { content: () => Promise.reject(new Error('content request failed: 503')) });
    await Promise.all(m.mountRoute(matchRoute('/timeline'), main, { lazy: false }));
    expect(mount).not.toHaveBeenCalled();
    expect(main.querySelector<HTMLElement>('[data-prerendered]')!.hidden).toBe(false);
    expect(main.querySelector('.bf-remote-notice')).not.toBeNull();
    expect(errors).toEqual([expect.objectContaining({ name: 'timeline', phase: 'load', message: 'content request failed: 503' })]);
  });

  it('passes the full context to the remote', async () => {
    let seen: RemoteContext | null = null;
    const main = page(['timeline']);
    const m = manager(
      loaderOf({
        timeline: async () => ({
          mount: async (_el, ctx) => {
            seen = ctx;
            return { unmount: async () => undefined };
          },
        }),
      }),
    );
    await Promise.all(m.mountRoute(matchRoute('/timeline'), main, { lazy: false }));
    expect(seen).toMatchObject({ route: { path: '/timeline', subPath: '' }, content, theme: 'dark', meta: { name: 'timeline', framework: 'vue', version: '2.0.0-t' } });
  });
});

/** A remote-rendered fragment as the Worker serves it. */
const fragment = (view: 'summary' | 'page', js: string) =>
  `<div class="bf-remote-host" data-remote="patents" data-version="4.0.0-p" data-view="${view}" data-js="${js}">` +
  `<template shadowrootmode="open"><link rel="stylesheet" href="/remotes/patents/4.0.0-p/styles.css">` +
  `<div class="bf-remote-root" data-ssr><p>server ${view}</p></div></template></div>`;

/** A page whose patents slot the Worker already filled (jsdom does not parse declarative shadow roots). */
function ssrPage(view: 'summary' | 'page', js: string) {
  document.body.innerHTML = `<main><div class="bf-slot" data-slot="patents" data-view="${view}"></div></main>`;
  insertFragment(document.querySelector<HTMLElement>('[data-slot]')!, fragment(view, js));
  return document.querySelector('main')!;
}

function stubObserver() {
  const ctl = { trigger: (_: Partial<IntersectionObserverEntry>[]) => undefined as void, observed: [] as Element[] };
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        ctl.trigger = cb;
      }
      observe(el: Element) {
        ctl.observed.push(el);
      }
      unobserve() {
        // not needed by these tests
      }
      disconnect() {
        // not needed by these tests
      }
    },
  );
  return ctl;
}

describe('MountManager: remote-rendered slots', () => {
  it('insertFragment attaches the declarative shadow root', () => {
    const main = ssrPage('page', 'load');
    const host = main.querySelector<HTMLElement>('.bf-remote-host')!;
    expect(host.shadowRoot?.querySelector('[data-ssr]')?.textContent).toBe('server page');
    expect(host.querySelector('template')).toBeNull();
  });

  it('a never view loads no JavaScript or content, and is marked as a summary', async () => {
    const load = vi.fn();
    const main = ssrPage('summary', 'never');
    const loadContent = vi.fn(async () => content);
    const m = manager({ load }, { content: loadContent });
    await Promise.all(m.mountRoute(matchRoute('/'), main, { lazy: true }));
    expect(load).not.toHaveBeenCalled();
    expect(loadContent).not.toHaveBeenCalled();
    expect(main.querySelector<HTMLElement>('[data-slot]')!.dataset['remoteState']).toBe('summary');
    expect(main.querySelector('[data-placeholder]')).toBeNull();
    expect(m.statuses.get('patents')?.state).toBe('summary');
  });

  it('a load view mounts at once in the existing shadow root and swaps out the server markup and stylesheet', async () => {
    const main = ssrPage('page', 'load');
    const host = main.querySelector<HTMLElement>('.bf-remote-host')!;
    let viewSeen: string | undefined;
    const m = manager(
      loaderOf({
        patents: async () => ({
          mount: async (el, ctx) => {
            viewSeen = ctx.view;
            // Mid-mount, the server markup is still what the visitor sees.
            expect(el.hidden).toBe(true);
            expect(host.shadowRoot!.querySelector('[data-ssr]')).not.toBeNull();
            el.innerHTML = '<p data-live>live</p>';
            return { unmount: async () => undefined };
          },
        }),
      }),
    );
    await Promise.all(m.mountRoute(matchRoute('/patents'), main, { lazy: false }));
    expect(viewSeen).toBe('page');
    expect(main.querySelectorAll('.bf-remote-host')).toHaveLength(1);
    const shadow = host.shadowRoot!;
    expect(shadow.querySelector('[data-ssr]')).toBeNull();
    expect(shadow.querySelector('link[rel="stylesheet"]')).toBeNull();
    expect(shadow.querySelector<HTMLElement>('.bf-remote-root')!.hidden).toBe(false);
    expect(shadow.querySelector('[data-live]')?.textContent).toBe('live');
    expect(host.dataset['state']).toBe('mounted');
  });

  it('a visible view waits until the slot is in view', async () => {
    const io = stubObserver();
    const load = vi.fn(async () => ({ mount: okMount('P') }));
    const main = ssrPage('page', 'visible');
    const m = manager({ load });
    const pending = m.mountRoute(matchRoute('/patents'), main, { lazy: false });
    await new Promise((r) => setTimeout(r, 10));
    expect(load).not.toHaveBeenCalled();
    io.trigger([{ isIntersecting: true, target: io.observed[0]! }]);
    await Promise.all(pending);
    expect(load).toHaveBeenCalledOnce();
    expect(m.statuses.get('patents')?.state).toBe('mounted');
  });

  it('a mount failure keeps the server markup visible and shows the notice', async () => {
    const main = ssrPage('page', 'load');
    const m = manager(loaderOf({ patents: async () => ({ mount: async () => Promise.reject(new Error('boom')) }) }));
    await Promise.all(m.mountRoute(matchRoute('/patents'), main, { lazy: false }));
    const shadow = main.querySelector<HTMLElement>('.bf-remote-host')!.shadowRoot!;
    expect(shadow.querySelector('[data-ssr]')?.textContent).toBe('server page');
    expect(shadow.querySelector('link[rel="stylesheet"]')).not.toBeNull();
    expect(shadow.querySelectorAll('.bf-remote-root')).toHaveLength(1);
    expect(main.querySelector('.bf-remote-notice')?.textContent).toContain('static version');
    expect(m.statuses.get('patents')?.state).toBe('failed');
  });

  it('on in-app navigation, fetches the fragment and applies its policy', async () => {
    document.body.innerHTML = '<main><div class="bf-slot" data-slot="patents" data-view="summary"></div></main>';
    const main = document.querySelector('main')!;
    const load = vi.fn();
    const fetchFragment = vi.fn(async () => fragment('summary', 'never'));
    const m = manager({ load }, { fetchFragment });
    await Promise.all(m.mountRoute(matchRoute('/'), main, { lazy: true }));
    expect(fetchFragment).toHaveBeenCalledWith('/fragments/patents/4.0.0-p/c/summary.html');
    expect(main.querySelector<HTMLElement>('.bf-remote-host')!.shadowRoot!.querySelector('[data-ssr]')?.textContent).toBe('server summary');
    expect(load).not.toHaveBeenCalled();
    expect(m.statuses.get('patents')?.state).toBe('summary');
  });

  it.each([
    ['is missing', async () => null],
    ['cannot be fetched', async () => Promise.reject(new Error('offline'))],
  ])('when a page fragment %s, mounts client-side and reports a fragment error', async (_label, fetchFragment) => {
    document.body.innerHTML = '<main><div class="bf-slot" data-slot="patents" data-view="page"></div></main>';
    const main = document.querySelector('main')!;
    const m = manager(loaderOf({ patents: async () => ({ mount: okMount('P') }) }), { fetchFragment });
    await Promise.all(m.mountRoute(matchRoute('/patents'), main, { lazy: false }));
    expect(main.querySelector('[data-placeholder]')).toBeNull();
    expect(m.statuses.get('patents')?.state).toBe('mounted');
    expect(main.querySelector<HTMLElement>('.bf-remote-host')!.shadowRoot!.querySelector('[data-live]')).not.toBeNull();
    expect(errors).toEqual([expect.objectContaining({ name: 'patents', version: '4.0.0-p', phase: 'fragment' })]);
  });

  it('with no fragment and a failing remote, shows the unavailable notice', async () => {
    document.body.innerHTML = '<main><div class="bf-slot" data-slot="patents" data-view="page"></div></main>';
    const main = document.querySelector('main')!;
    const m = manager(loaderOf({}), { fetchFragment: async () => null });
    await Promise.all(m.mountRoute(matchRoute('/patents'), main, { lazy: false }));
    expect(main.querySelector('.bf-remote-notice')?.textContent).toBe('The patents is unavailable right now.');
    expect(m.statuses.get('patents')?.state).toBe('failed');
  });
});

/** An achievements fragment for `subPath`. */
const detail = (id: string) =>
  `<div class="bf-remote-host" data-remote="achievements" data-version="1.0.0-a" data-view="page" data-js="load">` +
  `<template shadowrootmode="open"><div class="bf-remote-root" data-ssr><p>server ${id}</p></div></template></div>`;

describe('MountManager: sub-pages', () => {
  const open = (path: string) => {
    document.body.innerHTML = '<main><div class="bf-slot" data-slot="achievements" data-view="page"></div></main>';
    return { main: document.querySelector('main')!, route: matchRoute(path) };
  };

  it('fetches the route’s own fragment before the remote takes over', async () => {
    const { main, route } = open('/achievements/cloud-move');
    const fetchFragment = vi.fn(async () => detail('cloud-move'));
    let shown: string | null | undefined;
    const mount: Mount = async (el, ctx) => {
      shown = (el.getRootNode() as ShadowRoot).querySelector('[data-ssr]')?.textContent;
      return okMount('A')(el, ctx);
    };
    const m = manager(loaderOf({ achievements: async () => ({ mount }) }), { fetchFragment });
    await Promise.all(m.mountRoute(route, main, { lazy: false }));
    expect(fetchFragment).toHaveBeenCalledExactlyOnceWith('/fragments/achievements/1.0.0-a/c/page/cloud-move.html');
    expect(shown).toBe('server cloud-move');
    expect(m.statuses.get('achievements')?.state).toBe('mounted');
  });

  it.each(['/achievements/unknown-one', '/achievements/Not_An_Id'])('%s, which has no fragment, mounts the remote without reporting a failure', async (path) => {
    const { main, route } = open(path);
    const m = manager(loaderOf({ achievements: async () => ({ mount: okMount('A') }) }), { fetchFragment: async () => null });
    await Promise.all(m.mountRoute(route, main, { lazy: false }));
    expect(m.statuses.get('achievements')?.state).toBe('mounted');
    expect(errors).toEqual([]);
  });

  it('reports a sub-page fragment that could not be fetched, and still mounts', async () => {
    const { main, route } = open('/achievements/cloud-move');
    const m = manager(loaderOf({ achievements: async () => ({ mount: okMount('A') }) }), { fetchFragment: () => Promise.reject(new Error('offline')) });
    await Promise.all(m.mountRoute(route, main, { lazy: false }));
    expect(m.statuses.get('achievements')?.state).toBe('mounted');
    expect(errors).toEqual([expect.objectContaining({ name: 'achievements', phase: 'fragment', message: 'offline' })]);
  });
});

describe('MountManager: placeholders and failed summaries', () => {
  function home(names = ['patents']) {
    document.body.innerHTML =
      `<main>${names.map((n) => `<div class="bf-slot" data-slot="${n}" data-view="summary"></div>`).join('')}</main>` + '<p role="status" data-page-status></p>';
    return document.querySelector('main')!;
  }
  const slotOf = (name: string) => document.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;
  const status = () => document.querySelector('[data-page-status]')!.textContent;
  const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

  it('shows a placeholder until the summary has arrived and is styled', async () => {
    const main = home();
    let arrive: (html: string) => void = () => undefined;
    let styled: () => void = () => undefined;
    const m = manager(loaderOf({}), {
      fetchFragment: () => new Promise((r) => (arrive = r)),
      stylesReady: () => new Promise((r) => (styled = r)),
    });
    const done = m.mountRoute(matchRoute('/'), main, { lazy: true });
    const slot = slotOf('patents');
    expect(slot.hasAttribute('data-placeholder')).toBe(true);
    expect(slot.getAttribute('aria-busy')).toBe('true');
    expect(slot.dataset['remoteState']).toBe('pending');
    arrive(fragment('summary', 'never'));
    await tick();
    expect(slot.hasAttribute('data-placeholder')).toBe(true);
    styled();
    await Promise.all(done);
    expect(slot.hasAttribute('data-placeholder')).toBe(false);
    expect(slot.hasAttribute('aria-busy')).toBe(false);
    expect(slot.dataset['remoteState']).toBe('summary');
  });

  it('shows summaries while the shared components are still loading, or failed', async () => {
    for (const ui of [() => new Promise<void>(() => undefined), () => Promise.reject(new Error('404'))]) {
      const main = home();
      const m = manager(loaderOf({}), { ui, fetchFragment: async () => fragment('summary', 'never') });
      await Promise.all(m.mountRoute(matchRoute('/'), main, { lazy: true }));
      expect(slotOf('patents').dataset['remoteState']).toBe('summary');
    }
    expect(errors).toEqual([]);
  });

  it('announces a noticeable wait once for the whole page, and takes it back', async () => {
    const main = home(['patents', 'skills']);
    const arrive: ((html: string) => void)[] = [];
    const m = manager(loaderOf({}), { timeoutMs: 5000, fetchFragment: () => new Promise((r) => arrive.push(r)) });
    const done = m.mountRoute(matchRoute('/'), main, { lazy: true });
    expect(status()).toBe('');
    await tick(550);
    expect(status()).toBe('Loading…');
    for (const a of arrive) a(fragment('summary', 'never'));
    await Promise.all(done);
    expect(status()).toBe('');
  });

  it.each([
    ['is missing', async () => null, /no summary fragment for patents@4\.0\.0-p/],
    ['cannot be fetched', () => Promise.reject(new Error('offline')), /offline/],
    ['never arrives', () => new Promise<null>(() => undefined), /timed out/],
  ])('a summary that %s shows its error without loading the remote, and leaves the others alone', async (_label, failing, message) => {
    const main = home(['patents', 'skills']);
    const load = vi.fn();
    const fetchFragment = (url: string) => (url.includes('/patents/') ? failing() : Promise.resolve(fragment('summary', 'never')));
    const m = manager({ load }, { timeoutMs: 30, fetchFragment });
    await Promise.all(m.mountRoute(matchRoute('/'), main, { lazy: true }));
    const box = slotOf('patents').querySelector('.bf-slot-error')!;
    expect(box.textContent).toContain('Patents couldn’t be loaded.');
    expect(box.querySelector('button')?.textContent).toBe('Try again');
    expect(box.querySelector('a')?.getAttribute('href')).toBe('/patents');
    expect(slotOf('patents').hasAttribute('data-placeholder')).toBe(false);
    expect(status()).toBe('Patents couldn’t be loaded.');
    expect(m.statuses.get('patents')?.state).toBe('failed');
    expect(m.statuses.get('skills')?.state).toBe('summary');
    expect(slotOf('skills').querySelector('.bf-slot-error')).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(errors).toEqual([{ name: 'patents', version: '4.0.0-p', phase: 'fragment', message: expect.stringMatching(message) }]);
  });

  it('a retry that succeeds shows the summary and moves focus to the section', async () => {
    const main = home();
    const fetchFragment = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce(null).mockResolvedValue(fragment('summary', 'never'));
    const m = manager(loaderOf({}), { fetchFragment });
    await Promise.all(m.mountRoute(matchRoute('/'), main, { lazy: true }));
    const slot = slotOf('patents');
    slot.querySelector('button')!.click();
    expect(slot.querySelector('.bf-slot-error')).toBeNull();
    expect(slot.hasAttribute('data-placeholder')).toBe(true);
    await vi.waitFor(() => expect(slot.dataset['remoteState']).toBe('summary'));
    expect(slot.querySelector<HTMLElement>('.bf-remote-host')!.shadowRoot!.textContent).toContain('server summary');
    expect(document.activeElement).toBe(slot);
    expect(status()).toBe('');
  });

  it('a retry that fails shows the error again, with focus on the new button', async () => {
    const main = home();
    const m = manager(loaderOf({}), { fetchFragment: async () => null });
    await Promise.all(m.mountRoute(matchRoute('/'), main, { lazy: true }));
    const slot = slotOf('patents');
    const first = slot.querySelector('button')!;
    first.click();
    await vi.waitFor(() => expect(slot.querySelector('button')).not.toBeNull());
    expect(slot.querySelectorAll('.bf-slot-error')).toHaveLength(1);
    expect(slot.querySelector('button')).not.toBe(first);
    expect(document.activeElement).toBe(slot.querySelector('button'));
    expect(errors).toHaveLength(2);
  });

  it('leaving the page clears its placeholders and ignores late summaries', async () => {
    const main = home();
    let arrive: (html: string) => void = () => undefined;
    const m = manager(loaderOf({}), { fetchFragment: () => new Promise((r) => (arrive = r)) });
    const done = m.mountRoute(matchRoute('/'), main, { lazy: true });
    await m.unmountAll();
    expect(slotOf('patents').hasAttribute('data-placeholder')).toBe(false);
    main.replaceChildren();
    arrive(fragment('summary', 'never'));
    await Promise.all(done);
    expect(errors).toEqual([]);
    expect(m.statuses.get('patents')?.state).toBe('pending');
  });
});
