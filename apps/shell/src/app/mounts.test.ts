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
    achievements: {
      version: '1.0.0-a',
      entry: '/remotes/achievements/a/remoteEntry.js',
      type: 'module',
      scope: 'bf_achievements',
      framework: 'angular',
    },
    timeline: {
      version: '2.0.0-t',
      entry: '/remotes/timeline/t/remoteEntry.js',
      type: 'module',
      scope: 'bf_timeline',
      framework: 'vue',
    },
    skills: {
      version: '3.0.0-s',
      entry: '/remotes/skills/s/remoteEntry.js',
      type: 'script',
      scope: 'bf_skills',
      framework: 'react',
    },
    patents: {
      version: '4.0.0-p',
      entry: '/remotes/patents/p/remoteEntry.js',
      type: 'module',
      scope: 'bf_patents',
      framework: 'svelte',
    },
  },
};
const content = { version: 'c' } as unknown as CareerContentBundle;

/** A remote's fragment as the Worker serves it. */
const serverFragment = (name: string, view: 'summary' | 'page', js: string) => {
  const version = manifest.remotes[name]!.version;
  return (
    `<div class="bf-remote-host" data-remote="${name}" data-version="${version}" data-view="${view}" data-js="${js}">` +
    `<template shadowrootmode="open"><link rel="stylesheet" href="/remotes/${name}/${version}/styles.css">` +
    `<div class="bf-remote-root" data-ssr><p>server ${name} ${view}</p></div></template></div>`
  );
};

/** A page whose slots the Worker filled with each remote's page view, mounting at load (jsdom does not parse declarative shadow roots). */
function page(slots: string[]) {
  document.body.innerHTML = `<main>${slots.map((s) => `<div class="bf-slot" data-slot="${s}" data-view="page"></div>`).join('')}</main>`;
  for (const slot of document.querySelectorAll<HTMLElement>('[data-slot]'))
    insertFragment(slot, serverFragment(slot.dataset['slot']!, 'page', 'load'));
  return document.querySelector('main')!;
}

/** What the visitor sees in a slot's shadow root. */
const shown = (slot: Element) =>
  slot.querySelector<HTMLElement>('.bf-remote-host')?.shadowRoot?.textContent ?? '';

const okMount =
  (label: string, unmount = vi.fn(async () => undefined)): Mount =>
  async (el, ctx) => {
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
  return new MountManager({
    manifest,
    loader,
    content: async () => content,
    bus: getBus('shell'),
    theme: () => 'dark',
    timeoutMs: 200,
    stylesReady: async () => undefined,
    ...extra,
  });
}

describe('MountManager', () => {
  it('mounts a remote inside its own shadow root in place of the server markup', async () => {
    const main = page(['achievements']);
    const m = manager(loaderOf({ achievements: async () => ({ mount: okMount('A') }) }));
    await Promise.all(m.mountRoute(matchRoute('/achievements/cloud'), main));
    const slot = main.querySelector<HTMLElement>('[data-slot]')!;
    const host = slot.querySelector<HTMLElement>('.bf-remote-host')!;
    expect(host.shadowRoot).not.toBeNull();
    expect(host.shadowRoot!.querySelector('[data-live]')?.textContent).toBe('A:cloud:angular@1.0.0-a');
    expect(slot.querySelector('[data-live]')).toBeNull(); // isolated: not in light DOM
    expect(host.shadowRoot!.querySelector('[data-ssr]')).toBeNull();
    expect(slot.dataset['remoteState']).toBe('mounted');
    expect(m.statuses.get('achievements')).toMatchObject({
      state: 'mounted',
      version: '1.0.0-a',
      framework: 'angular',
    });
  });

  it('keeps the server markup and shows a notice when the entry fails to load', async () => {
    const main = page(['timeline']);
    const m = manager(loaderOf({ timeline: () => Promise.reject(new Error('404 remoteEntry.js')) }));
    await Promise.all(m.mountRoute(matchRoute('/timeline'), main));
    const slot = main.querySelector<HTMLElement>('[data-slot]')!;
    expect(shown(slot)).toContain('server timeline page');
    expect(slot.querySelector<HTMLElement>('.bf-remote-host')!.dataset['state']).toBe('failed');
    const notice = slot.querySelector('.bf-remote-notice');
    expect(notice?.getAttribute('role')).toBe('status');
    expect(notice?.textContent).toBe(
      'The interactive timeline is unavailable right now, so you’re seeing a static version.',
    );
    expect(slot.dataset['remoteState']).toBe('failed');
    expect(errors).toEqual([
      { name: 'timeline', version: '2.0.0-t', phase: 'load', message: '404 remoteEntry.js' },
    ]);
  });

  it('keeps the server markup when a remote throws during mount', async () => {
    const main = page(['skills']);
    const throwing: Mount = async (el) => {
      el.innerHTML = '<p>half-rendered</p>';
      throw new Error('boom');
    };
    const m = manager(loaderOf({ skills: async () => ({ mount: throwing }) }));
    await Promise.all(m.mountRoute(matchRoute('/skills'), main));
    const slot = main.querySelector<HTMLElement>('[data-slot]')!;
    expect(shown(slot)).toContain('server skills page');
    expect(shown(slot)).not.toContain('half-rendered');
    expect(errors).toEqual([{ name: 'skills', version: '3.0.0-s', phase: 'mount', message: 'boom' }]);
  });

  it('falls back when a remote does not respond within the timeout', async () => {
    const main = page(['timeline']);
    const m = manager(loaderOf({ timeline: () => new Promise(() => undefined) }), { timeoutMs: 30 });
    await Promise.all(m.mountRoute(matchRoute('/timeline'), main));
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
    await Promise.all(m.mountRoute(matchRoute('/'), main));
    expect([...m.statuses.values()].map((s) => [s.name, s.state])).toEqual([
      ['achievements', 'mounted'],
      ['timeline', 'failed'],
      ['skills', 'mounted'],
    ]);
  });

  it('unmountAll unmounts remotes and removes their hosts', async () => {
    const unmount = vi.fn(async () => undefined);
    const main = page(['skills']);
    const m = manager(loaderOf({ skills: async () => ({ mount: okMount('S', unmount) }) }));
    await Promise.all(m.mountRoute(matchRoute('/skills'), main));
    await m.unmountAll();
    expect(unmount).toHaveBeenCalledOnce();
    expect(main.querySelector('.bf-remote-host')).toBeNull();
  });

  it('a remote that finishes loading after navigation away is not mounted', async () => {
    let resolveLoad: (v: { mount: Mount }) => void = () => undefined;
    const unmount = vi.fn(async () => undefined);
    const main = page(['skills']);
    const m = manager({ load: () => new Promise((r) => (resolveLoad = r)) });
    const pending = m.mountRoute(matchRoute('/skills'), main);
    await m.unmountAll();
    resolveLoad({ mount: okMount('S', unmount) });
    await Promise.all(pending);
    expect(main.querySelector('.bf-remote-host')?.shadowRoot?.querySelector('[data-live]')).toBeNull();
  });

  it('does not mount remotes when the shared ui components are unavailable', async () => {
    const load = vi.fn();
    const main = page(['skills']);
    const m = manager({ load }, { ui: () => Promise.reject(new Error('404 ui.js')) });
    await Promise.all(m.mountRoute(matchRoute('/skills'), main));
    expect(load).not.toHaveBeenCalled();
    expect(m.statuses.get('skills')?.state).toBe('failed');
    expect(shown(main)).toContain('server skills page');
  });

  it('keeps the server markup when the career content cannot be loaded', async () => {
    const main = page(['timeline']);
    const mount = vi.fn(okMount('T'));
    const m = manager(loaderOf({ timeline: async () => ({ mount }) }), {
      content: () => Promise.reject(new Error('content request failed: 503')),
    });
    await Promise.all(m.mountRoute(matchRoute('/timeline'), main));
    expect(mount).not.toHaveBeenCalled();
    expect(shown(main)).toContain('server timeline page');
    expect(main.querySelector('.bf-remote-notice')).not.toBeNull();
    expect(errors).toEqual([
      expect.objectContaining({ name: 'timeline', phase: 'load', message: 'content request failed: 503' }),
    ]);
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
    await Promise.all(m.mountRoute(matchRoute('/timeline'), main));
    expect(seen).toMatchObject({
      route: { path: '/timeline', subPath: '' },
      content,
      theme: 'dark',
      meta: { name: 'timeline', framework: 'vue', version: '2.0.0-t' },
    });
  });
});

/** The patents remote's fragment as the Worker serves it. */
const fragment = (view: 'summary' | 'page', js: string) => serverFragment('patents', view, js);

/** A page whose patents slot the Worker already filled (jsdom does not parse declarative shadow roots). */
function ssrPage(view: 'summary' | 'page', js: string) {
  document.body.innerHTML = `<main><div class="bf-slot" data-slot="patents" data-view="${view}"></div></main>`;
  insertFragment(document.querySelector<HTMLElement>('[data-slot]')!, fragment(view, js));
  return document.querySelector('main')!;
}

function stubObserver() {
  const ctl = {
    trigger: (_: Partial<IntersectionObserverEntry>[]) => undefined as void,
    observed: [] as Element[],
  };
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

describe('MountManager: fragments and JavaScript policies', () => {
  it('insertFragment attaches the declarative shadow root', () => {
    const main = ssrPage('page', 'load');
    const host = main.querySelector<HTMLElement>('.bf-remote-host')!;
    expect(host.shadowRoot?.querySelector('[data-ssr]')?.textContent).toBe('server patents page');
    expect(host.querySelector('template')).toBeNull();
  });

  it('a never view loads no JavaScript or content, and is marked as a summary', async () => {
    const load = vi.fn();
    const main = ssrPage('summary', 'never');
    const loadContent = vi.fn(async () => content);
    const m = manager({ load }, { content: loadContent });
    await Promise.all(m.mountRoute(matchRoute('/'), main));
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
    await Promise.all(m.mountRoute(matchRoute('/patents'), main));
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
    const pending = m.mountRoute(matchRoute('/patents'), main);
    await new Promise((r) => setTimeout(r, 10));
    expect(load).not.toHaveBeenCalled();
    io.trigger([{ isIntersecting: true, target: io.observed[0]! }]);
    await Promise.all(pending);
    expect(load).toHaveBeenCalledOnce();
    expect(m.statuses.get('patents')?.state).toBe('mounted');
  });

  it('a mount failure keeps the server markup visible and shows the notice', async () => {
    const main = ssrPage('page', 'load');
    const m = manager(
      loaderOf({ patents: async () => ({ mount: async () => Promise.reject(new Error('boom')) }) }),
    );
    await Promise.all(m.mountRoute(matchRoute('/patents'), main));
    const shadow = main.querySelector<HTMLElement>('.bf-remote-host')!.shadowRoot!;
    expect(shadow.querySelector('[data-ssr]')?.textContent).toBe('server patents page');
    expect(shadow.querySelector('link[rel="stylesheet"]')).not.toBeNull();
    expect(shadow.querySelectorAll('.bf-remote-root')).toHaveLength(1);
    expect(main.querySelector('.bf-remote-notice')?.textContent).toContain('static version');
    expect(m.statuses.get('patents')?.state).toBe('failed');
  });

  it('on in-app navigation, fetches the fragment and applies its policy', async () => {
    document.body.innerHTML =
      '<main><div class="bf-slot" data-slot="patents" data-view="summary"></div></main>';
    const main = document.querySelector('main')!;
    const load = vi.fn();
    const fetchFragment = vi.fn(async () => fragment('summary', 'never'));
    const m = manager({ load }, { fetchFragment });
    await Promise.all(m.mountRoute(matchRoute('/'), main));
    expect(fetchFragment).toHaveBeenCalledWith('/fragments/patents/4.0.0-p/c/summary.html');
    expect(
      main.querySelector<HTMLElement>('.bf-remote-host')!.shadowRoot!.querySelector('[data-ssr]')
        ?.textContent,
    ).toBe('server patents summary');
    expect(load).not.toHaveBeenCalled();
    expect(m.statuses.get('patents')?.state).toBe('summary');
  });

  it.each([
    ['is missing', async () => null],
    ['cannot be fetched', async () => Promise.reject(new Error('offline'))],
  ])(
    'when a page fragment %s, mounts client-side and reports a fragment error',
    async (_label, fetchFragment) => {
      document.body.innerHTML =
        '<main><div class="bf-slot" data-slot="patents" data-view="page"></div></main>';
      const main = document.querySelector('main')!;
      const m = manager(loaderOf({ patents: async () => ({ mount: okMount('P') }) }), { fetchFragment });
      await Promise.all(m.mountRoute(matchRoute('/patents'), main));
      expect(main.querySelector('[data-placeholder]')).toBeNull();
      expect(m.statuses.get('patents')?.state).toBe('mounted');
      expect(
        main.querySelector<HTMLElement>('.bf-remote-host')!.shadowRoot!.querySelector('[data-live]'),
      ).not.toBeNull();
      expect(errors).toEqual([
        expect.objectContaining({ name: 'patents', version: '4.0.0-p', phase: 'fragment' }),
      ]);
    },
  );

  it('with no fragment and a failing remote, shows the unavailable notice', async () => {
    document.body.innerHTML = '<main><div class="bf-slot" data-slot="patents" data-view="page"></div></main>';
    const main = document.querySelector('main')!;
    const m = manager(loaderOf({}), { fetchFragment: async () => null });
    await Promise.all(m.mountRoute(matchRoute('/patents'), main));
    expect(main.querySelector('.bf-remote-notice')?.textContent).toBe(
      'The patents is unavailable right now.',
    );
    expect(m.statuses.get('patents')?.state).toBe('failed');
  });
});

/** An achievements fragment for `subPath`. */
const detail = (id: string) =>
  `<div class="bf-remote-host" data-remote="achievements" data-version="1.0.0-a" data-view="page" data-js="load">` +
  `<template shadowrootmode="open"><div class="bf-remote-root" data-ssr><p>server ${id}</p></div></template></div>`;

describe('MountManager: sub-pages', () => {
  const open = (path: string) => {
    document.body.innerHTML =
      '<main><div class="bf-slot" data-slot="achievements" data-view="page"></div></main>';
    return { main: document.querySelector('main')!, route: matchRoute(path) };
  };

  it('fetches the route’s own fragment before the remote takes over', async () => {
    const { main, route } = open('/achievements/cloud-move');
    const fetchFragment = vi.fn(async () => detail('cloud-move'));
    let seen: string | null | undefined;
    const mount: Mount = async (el, ctx) => {
      seen = (el.getRootNode() as ShadowRoot).querySelector('[data-ssr]')?.textContent;
      return okMount('A')(el, ctx);
    };
    const m = manager(loaderOf({ achievements: async () => ({ mount }) }), { fetchFragment });
    await Promise.all(m.mountRoute(route, main));
    expect(fetchFragment).toHaveBeenCalledExactlyOnceWith(
      '/fragments/achievements/1.0.0-a/c/page/cloud-move.html',
    );
    expect(seen).toBe('server cloud-move');
    expect(m.statuses.get('achievements')?.state).toBe('mounted');
  });

  it.each(['/achievements/unknown-one', '/achievements/Not_An_Id'])(
    '%s, which has no fragment, mounts the remote without reporting a failure',
    async (path) => {
      const { main, route } = open(path);
      const m = manager(loaderOf({ achievements: async () => ({ mount: okMount('A') }) }), {
        fetchFragment: async () => null,
      });
      await Promise.all(m.mountRoute(route, main));
      expect(m.statuses.get('achievements')?.state).toBe('mounted');
      expect(errors).toEqual([]);
    },
  );

  it('reports a sub-page fragment that could not be fetched, and still mounts', async () => {
    const { main, route } = open('/achievements/cloud-move');
    const m = manager(loaderOf({ achievements: async () => ({ mount: okMount('A') }) }), {
      fetchFragment: () => Promise.reject(new Error('offline')),
    });
    await Promise.all(m.mountRoute(route, main));
    expect(m.statuses.get('achievements')?.state).toBe('mounted');
    expect(errors).toEqual([
      expect.objectContaining({ name: 'achievements', phase: 'fragment', message: 'offline' }),
    ]);
  });
});

describe('MountManager: placeholders and failed summaries', () => {
  function home(names = ['patents']) {
    document.body.innerHTML =
      `<main>${names.map((n) => `<div class="bf-slot" data-slot="${n}" data-view="summary"></div>`).join('')}</main>` +
      '<p role="status" data-page-status></p>';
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
    const done = m.mountRoute(matchRoute('/'), main);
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
      await Promise.all(m.mountRoute(matchRoute('/'), main));
      expect(slotOf('patents').dataset['remoteState']).toBe('summary');
    }
    expect(errors).toEqual([]);
  });

  it('announces a noticeable wait once for the whole page, and takes it back', async () => {
    const main = home(['patents', 'skills']);
    const arrive: ((html: string) => void)[] = [];
    const m = manager(loaderOf({}), {
      timeoutMs: 5000,
      fetchFragment: () => new Promise((r) => arrive.push(r)),
    });
    const done = m.mountRoute(matchRoute('/'), main);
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
  ])(
    'a summary that %s shows its error without loading the remote, and leaves the others alone',
    async (_label, failing, message) => {
      const main = home(['patents', 'skills']);
      const load = vi.fn();
      const fetchFragment = (url: string) =>
        url.includes('/patents/') ? failing() : Promise.resolve(fragment('summary', 'never'));
      const m = manager({ load }, { timeoutMs: 30, fetchFragment });
      await Promise.all(m.mountRoute(matchRoute('/'), main));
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
      expect(errors).toEqual([
        { name: 'patents', version: '4.0.0-p', phase: 'fragment', message: expect.stringMatching(message) },
      ]);
    },
  );

  it('a retry that succeeds shows the summary and moves focus to the section', async () => {
    const main = home();
    const fetchFragment = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue(fragment('summary', 'never'));
    const m = manager(loaderOf({}), { fetchFragment });
    await Promise.all(m.mountRoute(matchRoute('/'), main));
    const slot = slotOf('patents');
    slot.querySelector('button')!.click();
    expect(slot.querySelector('.bf-slot-error')).toBeNull();
    expect(slot.hasAttribute('data-placeholder')).toBe(true);
    await vi.waitFor(() => expect(slot.dataset['remoteState']).toBe('summary'));
    expect(slot.querySelector<HTMLElement>('.bf-remote-host')!.shadowRoot!.textContent).toContain(
      'server patents summary',
    );
    expect(document.activeElement).toBe(slot);
    expect(status()).toBe('');
  });

  it('a retry that fails shows the error again, with focus on the new button', async () => {
    const main = home();
    const m = manager(loaderOf({}), { fetchFragment: async () => null });
    await Promise.all(m.mountRoute(matchRoute('/'), main));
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
    const done = m.mountRoute(matchRoute('/'), main);
    await m.unmountAll();
    expect(slotOf('patents').hasAttribute('data-placeholder')).toBe(false);
    main.replaceChildren();
    arrive(fragment('summary', 'never'));
    await Promise.all(done);
    expect(errors).toEqual([]);
    expect(m.statuses.get('patents')?.state).toBe('pending');
  });
});

describe('MountManager: the site-wide panel', () => {
  const agent = {
    version: '5.0.0-g',
    entry: '/remotes/agent/g/remoteEntry.js',
    type: 'script' as const,
    scope: 'bf_agent',
    framework: 'react',
  };
  const withAgent: DeploymentManifest = { ...manifest, remotes: { ...manifest.remotes, agent } };

  /** The agent's panel fragment as the Worker serves it: a link to `/ask`. */
  const launcher =
    `<div class="bf-remote-host" data-remote="agent" data-version="5.0.0-g" data-view="panel" data-js="interaction">` +
    `<template shadowrootmode="open"><div class="bf-remote-root" data-ssr><a href="/ask" data-agent-launcher>Ask about my career</a></div></template></div>`;

  /** A page with a timeline slot in `<main>`, and the panel slot after it, both filled by the Worker. */
  function pageWithPanel() {
    document.body.innerHTML =
      '<main><div class="bf-slot" data-slot="timeline" data-view="page"></div></main>' +
      '<div class="bf-slot" data-slot="agent" data-view="panel"></div>';
    insertFragment(
      document.querySelector<HTMLElement>('[data-slot="timeline"]')!,
      serverFragment('timeline', 'page', 'load'),
    );
    const panel = document.querySelector<HTMLElement>('[data-slot="agent"]')!;
    insertFragment(panel, launcher);
    return {
      main: document.querySelector('main')!,
      panel,
      link: panel.querySelector('.bf-remote-host')!.shadowRoot!.querySelector('a')!,
    };
  }

  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('loads no remote script until the visitor uses the launcher', async () => {
    const { panel } = pageWithPanel();
    const load = vi.fn(async () => ({ mount: okMount('G') }));
    const loadContent = vi.fn(async () => content);
    const m = manager({ load }, { manifest: withAgent, content: loadContent });
    m.mountSiteWide(matchRoute('/'));
    await tick();
    expect(load).not.toHaveBeenCalled();
    expect(loadContent).not.toHaveBeenCalled();
    expect(panel.dataset['remoteState']).toBe('summary');
    expect(panel.hasAttribute('data-placeholder')).toBe(false);
  });

  it('one activation prevents the link, shows the busy state, and mounts once with the panel open', async () => {
    const { panel, link } = pageWithPanel();
    const contexts: RemoteContext[] = [];
    let finish: () => void = () => undefined;
    const mount: Mount = async (el, ctx) => {
      contexts.push(ctx);
      await new Promise<void>((r) => (finish = r));
      el.innerHTML = '<p data-live>panel</p>';
      return { unmount: async () => undefined };
    };
    const load = vi.fn(async () => ({ mount }));
    const m = manager({ load }, { manifest: withAgent });
    const [done] = m.mountSiteWide(matchRoute('/timeline'));
    const click = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, button: 0 });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(panel.getAttribute('aria-busy')).toBe('true');
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
    await vi.waitFor(() => expect(contexts).toHaveLength(1));
    finish();
    await done;
    expect(load).toHaveBeenCalledOnce();
    expect(contexts[0]).toMatchObject({ view: 'panel', activated: true });
    expect(panel.hasAttribute('aria-busy')).toBe(false);
    expect(panel.querySelector('.bf-remote-host')!.shadowRoot!.querySelector('[data-live]')).not.toBeNull();
    expect(m.statuses.get('agent:panel')?.state).toBe('mounted');
  });

  it.each([
    ['Enter', true],
    [' ', true],
    ['Tab', false],
  ])('the %s key activates it: %s', async (key, activates) => {
    const { link } = pageWithPanel();
    const load = vi.fn(async () => ({ mount: okMount('G') }));
    const m = manager({ load }, { manifest: withAgent });
    m.mountSiteWide(matchRoute('/'));
    const press = new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true });
    link.dispatchEvent(press);
    await tick();
    expect(press.defaultPrevented).toBe(activates);
    expect(load).toHaveBeenCalledTimes(activates ? 1 : 0);
  });

  it('a modified click opens the link as usual', async () => {
    const { link } = pageWithPanel();
    const load = vi.fn(async () => ({ mount: okMount('G') }));
    const m = manager({ load }, { manifest: withAgent });
    m.mountSiteWide(matchRoute('/'));
    const click = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, ctrlKey: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it('navigating from / to /timeline never unmounts the panel', async () => {
    const { main, link } = pageWithPanel();
    const panelUnmount = vi.fn(async () => undefined);
    const m = manager(
      loaderOf({
        agent: async () => ({ mount: okMount('G', panelUnmount) }),
        timeline: async () => ({ mount: okMount('T') }),
      }),
      { manifest: withAgent },
    );
    await Promise.all(m.mountRoute(matchRoute('/'), main));
    const [done] = m.mountSiteWide(matchRoute('/'));
    link.click();
    await done;
    await m.unmountAll();
    main.innerHTML = '<div class="bf-slot" data-slot="timeline" data-view="page"></div>';
    insertFragment(
      main.querySelector<HTMLElement>('[data-slot]')!,
      serverFragment('timeline', 'page', 'load'),
    );
    await Promise.all(m.mountRoute(matchRoute('/timeline'), main));
    expect(m.mountSiteWide(matchRoute('/timeline'))).toEqual([]);
    expect(panelUnmount).not.toHaveBeenCalled();
    expect(m.statuses.get('agent:panel')?.state).toBe('mounted');
    expect(
      document.querySelector('[data-slot="agent"] .bf-remote-host')!.shadowRoot!.querySelector('[data-live]'),
    ).not.toBeNull();
  });

  it('a manifest without the agent leaves the slot empty, with no notice', async () => {
    const { panel } = pageWithPanel();
    const load = vi.fn();
    const m = manager({ load });
    expect(m.mountSiteWide(matchRoute('/'))).toEqual([]);
    expect(panel.childNodes).toHaveLength(0);
    expect(m.statuses.has('agent:panel')).toBe(false);
    expect(load).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
  });

  it('when the remote fails, keeps the link and says the agent is unavailable', async () => {
    const { panel, link } = pageWithPanel();
    const m = manager(loaderOf({}), { manifest: withAgent });
    const [done] = m.mountSiteWide(matchRoute('/'));
    link.click();
    await done;
    expect(panel.querySelector('.bf-remote-notice')?.textContent).toBe(
      'The career agent is unavailable right now.',
    );
    expect(
      panel.querySelector('.bf-remote-host')!.shadowRoot!.querySelector('a[href="/ask"]'),
    ).not.toBeNull();
    expect(m.statuses.get('agent:panel')?.state).toBe('failed');
    // The listeners are gone: the next click follows the link.
    const again = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true });
    link.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(false);
  });

  it('mounts with the route the visitor is on when they activate it, not the one they landed on', async () => {
    const { link } = pageWithPanel();
    const contexts: RemoteContext[] = [];
    const mount: Mount = async (el, ctx) => {
      contexts.push(ctx);
      return okMount('G')(el, ctx);
    };
    const m = manager({ load: async () => ({ mount }) }, { manifest: withAgent });
    let route = matchRoute('/ask');
    const [done] = m.mountSiteWide(() => route);
    route = matchRoute('/');
    link.click();
    await done;
    expect(contexts[0]?.route.path).toBe('/');
  });

  it('without its fragment, leaves the corner empty and never loads the agent', async () => {
    document.body.innerHTML = '<div class="bf-slot" data-slot="agent" data-view="panel"></div>';
    const panel = document.querySelector<HTMLElement>('[data-slot="agent"]')!;
    const load = vi.fn(async () => ({ mount: okMount('G') }));
    const m = manager({ load }, { manifest: withAgent, fetchFragment: async () => null });
    await Promise.all(m.mountSiteWide(matchRoute('/')));
    expect(load).not.toHaveBeenCalled();
    expect(panel.childNodes).toHaveLength(0);
    expect(m.statuses.get('agent:panel')?.state).toBe('failed');
    expect(errors).toHaveLength(1);
  });

  it('announces each mount with remote:mounted', async () => {
    const { link } = pageWithPanel();
    const seen: unknown[] = [];
    const off = getBus().subscribe('remote:mounted', (p) => seen.push(p));
    const m = manager({ load: async () => ({ mount: okMount('G') }) }, { manifest: withAgent });
    const [done] = m.mountSiteWide(matchRoute('/'));
    link.click();
    await done;
    off();
    expect(seen).toEqual([{ name: 'agent', version: '5.0.0-g', view: 'panel' }]);
  });
});
