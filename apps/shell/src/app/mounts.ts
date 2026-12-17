import { fragmentUrl, isJsPolicy, isSubPath, isViewName } from '@befreeman/mfe-contract';
import type {
  DeploymentManifest,
  EventBus,
  JsPolicy,
  RemoteContext,
  RemoteInstance,
  ViewName,
} from '@befreeman/mfe-contract';
import type { CareerContentBundle } from '@befreeman/content';
import { PREFIXES } from '@befreeman/page-templates';
import type { RemoteName, RouteMatch } from '@befreeman/page-templates';
import type { RemoteLoader } from './federation';
import { Placeholders, clearSlotError, showSlotError, stylesheetsSettled } from './slot-states';
import { withTimeout } from './timeout';

/** `summary`: a view the remote published as HTML, shown without any of its JavaScript. */
export type RemoteState = 'pending' | 'mounting' | 'mounted' | 'summary' | 'failed';

export interface RemoteStatus {
  name: string;
  version: string;
  framework: string;
  state: RemoteState;
  error?: string;
}

export interface MountDeps {
  manifest: DeploymentManifest;
  loader: RemoteLoader;
  /** The career content, loaded when a remote first mounts. */
  content: () => Promise<CareerContentBundle>;
  bus: EventBus;
  theme: () => 'light' | 'dark';
  timeoutMs: number;
  onStatus?: (status: RemoteStatus) => void;
  /** Resolves once the shared ui library is ready; remotes can't mount without it. Summaries don't wait. */
  ui?: () => Promise<void>;
  /** Fetch a fragment's HTML; null when it does not exist. */
  fetchFragment?: (url: string) => Promise<string | null>;
  /** Resolves when an inserted fragment's stylesheets have loaded or failed. */
  stylesReady?: (host: HTMLElement) => Promise<void>;
}

/** Why a slot's fragment could not be shown. `missing`: storage has no such fragment. */
interface FragmentFailure {
  missing: boolean;
  error: Error;
}

const LABELS: Record<string, string> = {
  achievements: 'achievements view',
  timeline: 'timeline',
  skills: 'skills radar',
  patents: 'patents',
  agent: 'career agent',
};

const SECTION_NAMES: Record<RemoteName, string> = {
  achievements: 'Achievements',
  timeline: 'Timeline',
  skills: 'Skills',
  patents: 'Patents',
  agent: 'Career agent',
};

interface Active {
  name: RemoteName;
  slot: HTMLElement;
  view: ViewName;
  host: HTMLElement | null;
  /** True when `host` is a remote-rendered fragment whose shadow root holds server markup. */
  ssr: boolean;
  instance: RemoteInstance | null;
  /** A site-wide slot, outside the route root: navigation never unmounts it. */
  siteWide?: boolean;
  /** Mounted because the visitor activated the slot (the `interaction` policy). */
  activated?: boolean;
  /** A site-wide slot's route, read when it mounts: the visitor may have navigated since the page loaded. */
  route?: () => RouteMatch;
}

/**
 * The key of a slot's status. The agent has a page slot (`/ask`) and the site-wide panel, which can be in different
 * states at once, so the panel's status has a key of its own.
 */
export function statusKey(name: string, view?: string): string {
  return view === 'panel' ? `${name}:panel` : name;
}

async function defaultFetchFragment(url: string): Promise<string | null> {
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

/** The slot's remote-rendered host, once its declarative shadow root is attached. */
function ssrHost(slot: HTMLElement): HTMLElement | null {
  const host = slot.querySelector<HTMLElement>(':scope > .bf-remote-host[data-view]');
  return host?.shadowRoot ? host : null;
}

/** Insert fragment HTML so its declarative shadow root is attached (innerHTML would leave a `<template>`). */
export function insertFragment(slot: HTMLElement, html: string): void {
  const el = slot as HTMLElement & { setHTMLUnsafe?: (html: string) => void };
  if (typeof el.setHTMLUnsafe === 'function') {
    el.setHTMLUnsafe(html);
    if (ssrHost(slot)) return;
  }
  slot.innerHTML = html;
  for (const template of slot.querySelectorAll<HTMLTemplateElement>('template[shadowrootmode]')) {
    const host = template.parentElement;
    if (!host || host.shadowRoot) continue;
    const shadow = host.attachShadow({
      mode: template.getAttribute('shadowrootmode') === 'closed' ? 'closed' : 'open',
    });
    shadow.append(template.content);
    template.remove();
  }
}

/**
 * Mounts remotes into their slots and keeps the page working when one fails:
 * each remote renders in its own shadow root, gets a load+mount time budget, and
 * on any error the slot's pre-rendered content stays visible with a notice.
 *
 * A remote-rendered slot holds the remote's own fragment (from the Worker, or
 * fetched on in-app navigation, behind a placeholder). Its `data-js` policy decides
 * whether the remote loads at all (`never`), when it scrolls into view (`visible`),
 * or at once (`load`); when it does, it mounts beside the server markup in the same
 * shadow root and replaces it in one frame.
 *
 * Without its fragment, a `page` slot mounts the remote anyway. A `summary` slot
 * never does: it shows an error the visitor can retry.
 *
 * Site-wide slots (the agent's `panel`) sit outside the route root and mount once, through `mountSiteWide`.
 * Their `interaction` policy loads the remote on the visitor's first activation of the slot.
 */
export class MountManager {
  private active: Active[] = [];
  private readonly siteWide: Active[] = [];
  private observer: IntersectionObserver | null = null;
  private generation = 0;
  private readonly placeholders = new Placeholders(document);
  readonly statuses = new Map<string, RemoteStatus>();

  constructor(private readonly deps: MountDeps) {}

  /** Fill and mount every slot under `root` for `route`, as each view's JavaScript policy says. */
  mountRoute(route: RouteMatch, root: ParentNode): Promise<void>[] {
    const gen = this.generation;
    const slots = [...root.querySelectorAll<HTMLElement>('[data-slot]')];
    return slots.map((slot) => {
      const name = slot.dataset['slot'] as RemoteName;
      const declared = slot.dataset['view'];
      const view: ViewName = isViewName(declared) ? declared : route.kind === 'home' ? 'summary' : 'page';
      this.markSlot(slot, name, 'pending');
      const entry: Active = { name, slot, view, host: null, ssr: false, instance: null };
      this.active.push(entry);
      return this.prepare(entry, route, gen);
    });
  }

  /**
   * Fill and mount the site-wide slots under `root` once. They sit outside the route root, so `unmountAll` never
   * touches them. A remote the manifest doesn't list leaves its slot empty, with no notice.
   */
  mountSiteWide(route: RouteMatch | (() => RouteMatch), root: ParentNode = document): Promise<void>[] {
    const current = typeof route === 'function' ? route : () => route;
    const slots = [...root.querySelectorAll<HTMLElement>('[data-slot][data-view="panel"]')];
    return slots.flatMap((slot) => {
      if (this.siteWide.some((e) => e.slot === slot)) return [];
      const name = slot.dataset['slot'] as RemoteName;
      if (!this.manifestEntry(name)) {
        slot.replaceChildren();
        return [];
      }
      this.markSlot(slot, name, 'pending');
      const entry: Active = {
        name,
        slot,
        view: 'panel',
        host: null,
        ssr: false,
        instance: null,
        siteWide: true,
        route: current,
      };
      this.siteWide.push(entry);
      return [this.prepare(entry, current(), this.generation)];
    });
  }

  async unmountAll(): Promise<void> {
    this.generation++;
    this.observer?.disconnect();
    this.observer = null;
    this.placeholders.clear();
    const current = this.active;
    this.active = [];
    await Promise.all(
      current.map(async (a) => {
        if (!a.instance) return;
        try {
          await a.instance.unmount();
        } catch (error) {
          this.report(a.name, 'unmount', error);
        } finally {
          a.host?.remove();
        }
      }),
    );
  }

  /** Resolve the slot's fragment and JavaScript policy, then mount now, when visible, or not at all. */
  private async prepare(entry: Active, route: RouteMatch, gen: number): Promise<void> {
    const { name, slot, view } = entry;
    const stale = () => this.isStale(entry, gen);
    let js: JsPolicy;
    const subPath = view === 'page' && route.owner === name ? route.subPath : '';
    const failure = ssrHost(slot) ? null : await this.fill(slot, name, view, subPath);
    if (stale()) return;
    const host = ssrHost(slot);
    if (host) {
      entry.host = host;
      entry.ssr = true;
      js = isJsPolicy(host.dataset['js']) ? host.dataset['js'] : 'load';
    } else {
      const error = failure?.error ?? new Error('the fragment has no markup');
      if (view === 'summary') return this.failSummary(entry, route, gen, error);
      // Without its launcher the panel has nothing to activate, and loading the agent on every page instead would
      // defeat its policy: leave the corner empty.
      if (view === 'panel') {
        slot.replaceChildren();
        this.markSlot(slot, name, 'failed', error.message);
        this.report(name, 'fragment', error);
        return;
      }
      // No fragment: the remote renders this page itself. A sub-page storage has never heard of isn't a
      // failure (the remote says so on the page); anything else is.
      if (!(failure?.missing && subPath)) this.report(name, 'fragment', error);
      js = 'load';
    }
    if (js === 'never') {
      this.markSlot(slot, name, 'summary');
      return;
    }
    if (js === 'interaction') return this.awaitInteraction(entry, route, gen);
    if (js === 'visible' && typeof IntersectionObserver !== 'undefined') {
      return new Promise<void>((resolve) => {
        this.observer ??= new IntersectionObserver(
          (entries) => {
            for (const e of entries) {
              if (!e.isIntersecting) continue;
              this.observer?.unobserve(e.target);
              (e.target as HTMLElement & { __bfMount?: () => void }).__bfMount?.();
            }
          },
          { rootMargin: '300px 0px' },
        );
        (slot as HTMLElement & { __bfMount?: () => void }).__bfMount = () =>
          void this.mountOne(entry, route, gen).then(resolve);
        this.observer.observe(slot);
      });
    }
    return this.mountOne(entry, route, gen);
  }

  /**
   * Until the visitor's first click, or Enter or Space, inside the slot, it is the server's HTML (for the panel, a
   * link to `/ask`). That activation is taken from the link: the slot shows it is busy, and the remote loads and
   * mounts with `activated`, so it opens at once. A modified click still opens the link, in a new tab or window.
   */
  private awaitInteraction(entry: Active, route: RouteMatch, gen: number): Promise<void> {
    const { name, slot } = entry;
    this.markSlot(slot, name, 'summary');
    return new Promise<void>((resolve) => {
      const activate = (event: Event) => {
        if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
        if (
          event instanceof MouseEvent &&
          (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        )
          return;
        event.preventDefault();
        slot.removeEventListener('click', activate);
        slot.removeEventListener('keydown', activate);
        slot.setAttribute('aria-busy', 'true');
        if (entry.host) entry.host.dataset['state'] = 'loading';
        entry.activated = true;
        void this.mountOne(entry, route, gen).finally(() => {
          slot.removeAttribute('aria-busy');
          resolve();
        });
      };
      slot.addEventListener('click', activate);
      slot.addEventListener('keydown', activate);
    });
  }

  private isStale(entry: Active, gen: number): boolean {
    return !entry.slot.isConnected || (!entry.siteWide && gen !== this.generation);
  }

  /**
   * Fetch a slot's fragment and insert it behind the placeholder, revealing it once it is styled. Resolves to
   * null, or to why there is nothing to show; the placeholder then stays for the caller to resolve.
   */
  private async fill(
    slot: HTMLElement,
    name: string,
    view: ViewName,
    subPath: string,
  ): Promise<FragmentFailure | null> {
    // The panel is a launcher in a corner: a skeleton would only draw a box where nothing goes.
    if (view !== 'panel') this.placeholders.show(slot);
    const version = this.manifestEntry(name)?.version ?? 'n/a';
    const none = new Error(`no ${view} fragment for ${name}@${version}${subPath && ` (${subPath})`}`);
    if (subPath && !isSubPath(subPath)) return { missing: true, error: none };
    const url = fragmentUrl(this.deps.manifest, name, view, subPath);
    if (!url) return { missing: false, error: none };
    let html: string | null;
    try {
      html = await withTimeout(
        (this.deps.fetchFragment ?? defaultFetchFragment)(url),
        this.deps.timeoutMs,
        `fetching ${url}`,
      );
    } catch (error) {
      return { missing: false, error: error instanceof Error ? error : new Error(String(error)) };
    }
    if (!html) return { missing: true, error: none };
    if (!slot.isConnected) return null;
    insertFragment(slot, html);
    const host = ssrHost(slot);
    if (!host) {
      slot.replaceChildren();
      return { missing: false, error: new Error(`${url} has no markup`) };
    }
    // Unstyled markup is still readable, so a stylesheet that never answers only delays the reveal.
    await withTimeout(
      (this.deps.stylesReady ?? stylesheetsSettled)(host),
      this.deps.timeoutMs,
      `styles of ${url}`,
    ).catch(() => undefined);
    this.placeholders.hide(slot);
    return null;
  }

  /** Show a summary's error with a way to retry. The remote's own code is never loaded in its place. */
  private failSummary(entry: Active, route: RouteMatch, gen: number, error: Error, retried = false): void {
    const { name, slot } = entry;
    const label = SECTION_NAMES[name];
    this.placeholders.hide(slot);
    this.markSlot(slot, name, 'failed', error.message);
    this.report(name, 'fragment', error);
    this.placeholders.announce(`${label} couldn’t be loaded.`);
    const button = showSlotError(slot, {
      label,
      href: PREFIXES[name],
      onRetry: () => void this.retrySummary(entry, route, gen),
    });
    if (retried) button.focus();
  }

  private async retrySummary(entry: Active, route: RouteMatch, gen: number): Promise<void> {
    const { name, slot } = entry;
    clearSlotError(slot);
    // The button that had focus is gone: hold it on the section, where the summary or the error will be.
    slot.tabIndex = -1;
    slot.focus({ preventScroll: true });
    this.placeholders.announce('');
    this.markSlot(slot, name, 'pending');
    const failure = await this.fill(slot, name, 'summary', '');
    if (gen !== this.generation || !slot.isConnected) return;
    if (failure) return this.failSummary(entry, route, gen, failure.error, true);
    entry.host = ssrHost(slot);
    entry.ssr = true;
    this.markSlot(slot, name, 'summary');
  }

  private manifestEntry(name: string) {
    return this.deps.manifest.remotes[name];
  }

  private setStatus(status: RemoteStatus, view?: string) {
    this.statuses.set(statusKey(status.name, view), status);
    this.deps.onStatus?.(status);
  }

  private markSlot(slot: HTMLElement, name: string, state: RemoteState, error?: string) {
    const entry = this.manifestEntry(name);
    slot.dataset['remoteState'] = state;
    slot.dataset['remoteFramework'] = entry?.framework ?? 'unknown';
    this.setStatus(
      {
        name,
        version: entry?.version ?? 'n/a',
        framework: entry?.framework ?? 'unknown',
        state,
        ...(error ? { error } : {}),
      },
      slot.dataset['view'],
    );
  }

  private context(
    name: string,
    route: RouteMatch,
    view: ViewName,
    content: CareerContentBundle,
    activated = false,
  ): RemoteContext<CareerContentBundle> {
    const entry = this.manifestEntry(name);
    return {
      ...(activated ? { activated: true } : {}),
      route: {
        path: route.path,
        subPath: route.owner === name ? route.subPath : '',
        query: new URLSearchParams(location.search),
      },
      view,
      content,
      bus: this.deps.bus,
      theme: this.deps.theme(),
      meta: { name, version: entry?.version ?? 'n/a', framework: entry?.framework ?? 'unknown' },
    };
  }

  private report(name: string, phase: 'load' | 'fragment' | 'mount' | 'unmount' | 'runtime', error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[shell] remote "${name}" failed during ${phase}:`, error);
    this.deps.bus.publish('remote:error', {
      name,
      version: this.manifestEntry(name)?.version ?? 'n/a',
      phase,
      message,
    });
  }

  private async mountOne(entry: Active, mountedAt: RouteMatch, gen: number): Promise<void> {
    const { name, slot } = entry;
    const route = entry.route?.() ?? mountedAt;
    const stale = () => this.isStale(entry, gen);
    let phase: 'load' | 'mount' = 'load';
    let el: HTMLElement | null = null;
    this.markSlot(slot, name, 'mounting');
    try {
      await this.deps.ui?.().catch(() => {
        throw new Error('shared ui components unavailable');
      });
      if (stale()) return;
      if (!this.manifestEntry(name)) throw new Error(`remote "${name}" is not in the manifest`);
      const [mod, content] = await Promise.all([
        withTimeout(this.deps.loader.load(name), this.deps.timeoutMs, `loading ${name}`),
        withTimeout(this.deps.content(), this.deps.timeoutMs, 'loading the career content'),
      ]);
      if (stale()) return;

      phase = 'mount';
      let host = entry.ssr ? entry.host : null;
      if (!host?.shadowRoot) {
        host = document.createElement('div');
        host.className = 'bf-remote-host';
        host.dataset['remote'] = name;
        host.attachShadow({ mode: 'open' });
        slot.append(host);
        entry.host = host;
        entry.ssr = false;
      }
      const shadow = host.shadowRoot as ShadowRoot;
      host.dataset['state'] = 'mounting';
      el = document.createElement('div');
      el.className = 'bf-remote-root';
      // Beside server markup, the live root stays hidden until the swap.
      if (entry.ssr) el.hidden = true;
      shadow.append(el);

      const instance = await withTimeout(
        mod.mount(el, this.context(name, route, entry.view, content, entry.activated)),
        this.deps.timeoutMs,
        `mounting ${name}`,
      );
      if (stale()) {
        await instance.unmount().catch(() => undefined);
        if (entry.ssr) el.remove();
        else host.remove();
        return;
      }
      entry.instance = instance;
      // Swap in one frame: drop any server markup and its stylesheet, and reveal the live remote.
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      this.placeholders.hide(slot);
      if (entry.ssr) {
        // `:scope` matches nothing on a ShadowRoot, so walk its direct children.
        for (const node of [...shadow.children])
          if (node.hasAttribute('data-ssr') || node.matches('link[rel="stylesheet"]')) node.remove();
        el.hidden = false;
      }
      host.dataset['state'] = 'mounted';
      slot.querySelector(':scope > .bf-remote-notice')?.remove();
      this.markSlot(slot, name, 'mounted');
      this.deps.bus.publish('remote:mounted', {
        name,
        version: this.manifestEntry(name)?.version ?? 'n/a',
        view: entry.view,
      });
    } catch (error) {
      if (entry.ssr) {
        // Keep the server markup: it is the static version.
        el?.remove();
        if (entry.host) entry.host.dataset['state'] = 'failed';
      } else {
        entry.host?.remove();
        entry.host = null;
      }
      this.placeholders.hide(slot);
      if (!stale() && !slot.querySelector(':scope > .bf-remote-notice')) {
        const notice = document.createElement('p');
        notice.className = 'bf-remote-notice';
        notice.setAttribute('role', 'status');
        const label = LABELS[name] ?? name;
        // The panel's server markup is a link to `/ask`, which still works: no "static version" to speak of.
        notice.textContent =
          entry.ssr && entry.view !== 'panel'
            ? `The interactive ${label} is unavailable right now, so you’re seeing a static version.`
            : `The ${label} is unavailable right now.`;
        slot.prepend(notice);
      }
      this.markSlot(slot, name, 'failed', error instanceof Error ? error.message : String(error));
      this.report(name, phase, error);
    }
  }
}
