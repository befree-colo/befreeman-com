import { pageTitle, routeView, sectionTitle } from '@befreeman/page-templates';
import type { RouteMatch } from '@befreeman/page-templates';
import type { ContentLoader } from './content-loader';

export interface ViewDeps {
  doc: Document;
  content: ContentLoader;
  /** Load the current URL from the server, when it can't be rendered here. */
  reload: () => void;
}

/**
 * Puts a route's `<main>` and title on the page. Section pages are only slots, so they render at once and take
 * the profile name from the header; the home page's hero and an achievement's title need the content bundle.
 */
export function createView({ doc, content, reload }: ViewDeps) {
  let latest = 0;

  return {
    /**
     * Render `route`, keeping the pre-rendered page it arrived with. Resolves to `<main>`, or null when a newer
     * render replaced this one or the page is being loaded from the server instead. `clear` runs just before
     * the old view is removed.
     */
    async render(
      route: RouteMatch,
      initial: boolean,
      clear: () => Promise<void> = async () => undefined,
    ): Promise<HTMLElement | null> {
      const ticket = ++latest;
      const main = doc.getElementById('main');
      if (!main) throw new Error('missing <main id="main">');
      const prerendered = initial && main.dataset['routePath'] === route.path;

      let bundle = null;
      if (!prerendered && route.kind === 'home') {
        try {
          bundle = await content.load();
        } catch (error) {
          if (initial) throw error; // nothing pre-rendered to fall back to
          console.error('[shell] content unavailable; loading the home page from the server', error);
          if (ticket === latest) reload();
          return null;
        }
      }
      await clear();
      if (ticket !== latest) return null;
      if (prerendered) return main;

      main.innerHTML = routeView(route, bundle).__html;
      main.dataset['routePath'] = route.path;
      if (bundle) doc.title = pageTitle(route, bundle);
      else if (route.kind !== 'home') {
        doc.title = sectionTitle(route.kind, doc.querySelector('[data-brand]')?.textContent?.trim() ?? '');
        if (route.kind === 'achievements' && route.subPath) {
          content.load().then(
            (b) => {
              if (ticket === latest) doc.title = pageTitle(route, b);
            },
            () => undefined, // the section reports the failure; its general title stays
          );
        }
      }
      return main;
    },
  };
}
