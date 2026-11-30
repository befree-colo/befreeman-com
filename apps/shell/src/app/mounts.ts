import { fragmentUrl, isJsPolicy, isViewName } from '@befreeman/mfe-contract';
import type { DeploymentManifest, EventBus, JsPolicy, RemoteContext, RemoteInstance, ViewName } from '@befreeman/mfe-contract';
import type { CareerContentBundle } from '@befreeman/content';
import type { RemoteName, RouteMatch } from '@befreeman/page-templates';
import type { RemoteLoader } from './federation';
import { withTimeout } from './timeout';

/** `static`: a remote-rendered view that needs no JavaScript, shown as the server rendered it. */
export type RemoteState = 'pending' | 'mounting' | 'mounted' | 'static' | 'failed';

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
  content: CareerContentBundle;
  bus: EventBus;
  theme: () => 'light' | 'dark';
  timeoutMs: number;
  onStatus?: (status: RemoteStatus) => void;
  /** Whether remotes may mount at all (false when the shared ui library failed). */
  canMount?: () => boolean;
  /** Fetch a fragment's HTML for in-app navigation; null when it does not exist. */
  fetchFragment?: (url: string) => Promise<string | null>;
}

const LABELS: Record<string, string> = {
  achievements: 'achievements view',
  timeline: 'timeline',
  skills: 'skills radar',
  patents: 'patents',
};

interface Active {
  name: RemoteName;
  slot: HTMLElement;
  view: ViewName;
  host: HTMLElement | null;
  /** True when `host` is a remote-rendered fragment whose shadow root holds server markup. */
  ssr: boolean;
  instance: RemoteInstance | null;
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
    const shadow = host.attachShadow({ mode: template.getAttribute('shadowrootmode') === 'closed' ? 'closed' : 'open' });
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
 * fetched on in-app navigation). Its `data-js` policy decides whether the remote
 * loads at all (`never`), when it scrolls into view (`visible`), or at once
 * (`load`); when it does, it mounts beside the server markup in the same shadow
 * root and replaces it in one frame.
 */
export class MountManager {
  private active: Active[] = [];
  private observer: IntersectionObserver | null = null;
  private generation = 0;
  readonly statuses = new Map<string, RemoteStatus>();

  constructor(private readonly deps: MountDeps) {}

  /** Mount every slot under `root` for `route`; shell-rendered slots lazily (near the viewport) when `lazy`. */
  mountRoute(route: RouteMatch, root: ParentNode, opts: { lazy: boolean }): Promise<void>[] {
    const gen = this.generation;
    const slots = [...root.querySelectorAll<HTMLElement>('[data-slot]')];
    return slots.map((slot) => {
      const name = slot.dataset['slot'] as RemoteName;
      const declared = slot.dataset['view'];
      const view: ViewName = isViewName(declared) ? declared : route.kind === 'home' ? 'summary' : 'page';
      this.markSlot(slot, name, 'pending');
      const entry: Active = { name, slot, view, host: null, ssr: false, instance: null };
      this.active.push(entry);
      return this.prepare(entry, route, gen, opts.lazy);
    });
  }

  async unmountAll(): Promise<void> {
    this.generation++;
    this.observer?.disconnect();
    this.observer = null;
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
  private async prepare(entry: Active, route: RouteMatch, gen: number, lazy: boolean): Promise<void> {
    const { name, slot, view } = entry;
    const stale = () => gen !== this.generation || !slot.isConnected;
    let js: JsPolicy | null = null; // null: a shell-rendered fallback slot
    if (slot.hasAttribute('data-view')) {
      let host = ssrHost(slot);
      if (!host) {
        const html = await this.loadFragment(name, view);
        if (stale()) return;
        if (html) insertFragment(slot, html);
        host = ssrHost(slot);
      }
      if (host) {
        entry.host = host;
        entry.ssr = true;
        js = isJsPolicy(host.dataset['js']) ? host.dataset['js'] : 'load';
      } else {
        // No fragment: render client-side whatever the policy, and say so loudly.
        this.report(name, 'fragment', new Error(`no ${view} fragment for ${name}@${this.manifestEntry(name)?.version ?? 'n/a'}`));
        js = 'load';
      }
    }
    if (js === 'never') {
      this.markSlot(slot, name, 'static');
      return;
    }
    const whenVisible = js === 'visible' || (js === null && lazy);
    if (whenVisible && typeof IntersectionObserver !== 'undefined') {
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
        (slot as HTMLElement & { __bfMount?: () => void }).__bfMount = () => void this.mountOne(entry, route, gen).then(resolve);
        this.observer.observe(slot);
      });
    }
    return this.mountOne(entry, route, gen);
  }

  private async loadFragment(name: string, view: ViewName): Promise<string | null> {
    const url = fragmentUrl(this.deps.manifest, name, view);
    if (!url) return null;
    try {
      return await withTimeout((this.deps.fetchFragment ?? defaultFetchFragment)(url), this.deps.timeoutMs, `fetching ${url}`);
    } catch (error) {
      console.error(`[shell] fragment ${url} could not be fetched:`, error);
      return null;
    }
  }

  private manifestEntry(name: string) {
    return this.deps.manifest.remotes[name];
  }

  private setStatus(status: RemoteStatus) {
    this.statuses.set(status.name, status);
    this.deps.onStatus?.(status);
  }

  private markSlot(slot: HTMLElement, name: string, state: RemoteState, error?: string) {
    const entry = this.manifestEntry(name);
    slot.dataset['remoteState'] = state;
    slot.dataset['remoteFramework'] = entry?.framework ?? 'unknown';
    this.setStatus({
      name,
      version: entry?.version ?? 'n/a',
      framework: entry?.framework ?? 'unknown',
      state,
      ...(error ? { error } : {}),
    });
  }

  private context(name: string, route: RouteMatch, view: ViewName): RemoteContext<CareerContentBundle> {
    const entry = this.manifestEntry(name);
    return {
      route: { path: route.path, subPath: route.owner === name ? route.subPath : '', query: new URLSearchParams(location.search) },
      view,
      content: this.deps.content,
      bus: this.deps.bus,
      theme: this.deps.theme(),
      meta: { name, version: entry?.version ?? 'n/a', framework: entry?.framework ?? 'unknown' },
    };
  }

  private report(name: string, phase: 'load' | 'fragment' | 'mount' | 'unmount' | 'runtime', error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[shell] remote "${name}" failed during ${phase}:`, error);
    this.deps.bus.publish('remote:error', { name, version: this.manifestEntry(name)?.version ?? 'n/a', phase, message });
  }

  private async mountOne(entry: Active, route: RouteMatch, gen: number): Promise<void> {
    const { name, slot } = entry;
    const stale = () => gen !== this.generation || !slot.isConnected;
    const prerendered = slot.querySelector<HTMLElement>(':scope > [data-prerendered]');
    let phase: 'load' | 'mount' = 'load';
    let el: HTMLElement | null = null;
    this.markSlot(slot, name, 'mounting');
    try {
      if (this.deps.canMount && !this.deps.canMount()) throw new Error('shared ui components unavailable');
      if (!this.manifestEntry(name)) throw new Error(`remote "${name}" is not in the manifest`);
      const mod = await withTimeout(this.deps.loader.load(name), this.deps.timeoutMs, `loading ${name}`);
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

      const instance = await withTimeout(mod.mount(el, this.context(name, route, entry.view)), this.deps.timeoutMs, `mounting ${name}`);
      if (stale()) {
        await instance.unmount().catch(() => undefined);
        if (entry.ssr) el.remove();
        else host.remove();
        return;
      }
      entry.instance = instance;
      // Swap in one frame: hide the static fallback (or drop the server markup and its stylesheet), reveal the live remote.
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      if (prerendered) prerendered.hidden = true;
      if (entry.ssr) {
        // `:scope` matches nothing on a ShadowRoot, so walk its direct children.
        for (const node of [...shadow.children]) if (node.hasAttribute('data-ssr') || node.matches('link[rel="stylesheet"]')) node.remove();
        el.hidden = false;
      }
      host.dataset['state'] = 'mounted';
      slot.querySelector(':scope > .bf-remote-notice')?.remove();
      this.markSlot(slot, name, 'mounted');
    } catch (error) {
      if (entry.ssr) {
        // Keep the server markup: it is the static version.
        el?.remove();
        if (entry.host) entry.host.dataset['state'] = 'failed';
      } else {
        entry.host?.remove();
        entry.host = null;
      }
      if (prerendered) prerendered.hidden = false;
      if (!stale() && !slot.querySelector(':scope > .bf-remote-notice')) {
        const notice = document.createElement('p');
        notice.className = 'bf-remote-notice';
        notice.setAttribute('role', 'status');
        const label = LABELS[name] ?? name;
        notice.textContent =
          prerendered || entry.ssr
            ? `The interactive ${label} is unavailable right now, so you’re seeing a static version.`
            : `The ${label} is unavailable right now.`;
        slot.prepend(notice);
      }
      this.markSlot(slot, name, 'failed', error instanceof Error ? error.message : String(error));
      this.report(name, phase, error);
    }
  }
}
