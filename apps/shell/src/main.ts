import './styles.css';
import { configureBus, getBus } from '@befreeman/mfe-contract';
import { contactLinks, footer, matchRoute, panelSlot } from '@befreeman/page-templates';
import type { RouteMatch } from '@befreeman/page-templates';
import { ArchitectureView } from './app/arch-view';
import { initContact } from './app/contact';
import { createContentLoader } from './app/content-loader';
import type { ContentLoader } from './app/content-loader';
import { PRODUCTION, REMOTE_TIMEOUT_MS, UI_TIMEOUT_MS } from './app/env';
import { createRemoteLoader } from './app/federation';
import { fetchContent, fetchManifest } from './app/manifest';
import { MountManager } from './app/mounts';
import { createRouter } from './app/router';
import { createThemeController } from './app/theme';
import { loadUi } from './app/ui-loader';
import { createView } from './app/view';

/** Fill the header and footer when the page wasn't pre-rendered (the dev server). */
async function renderChrome(doc: Document, content: ContentLoader) {
  const foot = doc.getElementById('contact');
  if (!foot || foot.children.length) return;
  const bundle = await content.load();
  const brand = doc.querySelector('[data-brand]');
  if (brand) brand.textContent = bundle.profile.name;
  foot.innerHTML = footer(bundle).__html;
  const links = doc.querySelector('[data-contact-links]');
  if (links) links.innerHTML = contactLinks(bundle).__html;
}

/** The site-wide slots follow the footer. A pre-rendered page has them; the dev server's template doesn't. */
function ensureSiteWideSlots(doc: Document) {
  if (doc.querySelector('[data-slot][data-view="panel"]')) return;
  doc.getElementById('contact')?.insertAdjacentHTML('afterend', panelSlot().__html);
}

/** Site-wide slots step aside on their own remote's page (the agent's panel on `/ask`, which is the conversation). */
function placeSiteWideSlots(doc: Document, route: RouteMatch) {
  for (const slot of doc.querySelectorAll<HTMLElement>('[data-slot][data-view="panel"]'))
    slot.hidden = route.owner === slot.dataset['slot'];
}

async function bootstrap(doc: Document = document): Promise<void> {
  configureBus({ diagnostics: !PRODUCTION });
  const bus = getBus('shell');
  const theme = createThemeController(bus);
  let mounts: MountManager | null = null;
  const arch = new ArchitectureView(
    doc,
    doc.getElementById('arch-toggle') as HTMLButtonElement | null,
    null,
    () => mounts?.statuses ?? new Map(),
  );

  const manifest = await fetchManifest();
  const content = createContentLoader(() => fetchContent(manifest.content.url));
  await renderChrome(doc, content);
  initContact(doc, content);

  const ui = loadUi(manifest.ui.entry, UI_TIMEOUT_MS);
  ui.catch((error: unknown) => {
    console.error('[shell] shared ui components failed to load', error);
    bus.publish('remote:error', {
      name: 'ui',
      version: manifest.ui.version,
      phase: 'load',
      message: String(error),
    });
  });

  mounts = new MountManager({
    manifest,
    loader: createRemoteLoader(manifest),
    content: () => content.load(),
    bus,
    theme: () => theme.current,
    timeoutMs: REMOTE_TIMEOUT_MS,
    ui: () => ui,
    onStatus: () => arch.refresh(),
  });
  const remotes = mounts;
  arch.setManifest(manifest);

  // Navigations can overlap (a tap while the first page is still starting). Only the latest may render and
  // mount: `view.render` resolves to null for one that was overtaken.
  const view = createView({ doc, content, reload: () => location.reload() });
  const show = async (route: RouteMatch, prev: RouteMatch | null) => {
    // Every section page's remote needs the content: ask for it now, alongside the page's fragment.
    if (route.owner) content.load().catch(() => undefined);
    const main = await view.render(route, prev === null, () => remotes.unmountAll());
    if (!main) return;
    arch.refresh();
    if (prev) {
      window.scrollTo({ top: 0 });
      main.focus({ preventScroll: true });
    }
    placeSiteWideSlots(doc, route);
    bus.publish('route:changed', { path: route.path, subPath: route.subPath, owner: route.owner });
    remotes.mountRoute(route, main);
  };

  const router = createRouter(bus, (route, prev) => show(route, prev));
  const first = router.current ?? matchRoute(location.pathname);
  await show(first, null);
  // Once, outside the route root: navigation never unmounts the panel, so its conversation stays open.
  ensureSiteWideSlots(doc);
  placeSiteWideSlots(doc, first);
  remotes.mountSiteWide(() => router.current, doc);
  doc.documentElement.dataset['shellReady'] = 'true';
}

bootstrap().catch((error: unknown) => {
  console.error('[shell] failed to start; the pre-rendered page remains usable', error);
  document.documentElement.dataset['shellError'] = 'true';
});
