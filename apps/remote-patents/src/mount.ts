import { flushSync, mount as mountSvelte, unmount as unmountSvelte } from 'svelte';
import type { CareerContentBundle } from '@befreeman/content';
import { adoptStyles, createShadowStyles } from '@befreeman/design-system';
import { defineRemote } from '@befreeman/mfe-contract';
import css from './styles.css?inline';
import Patents from './Patents.svelte';
import PatentsSummary from './PatentsSummary.svelte';
import { PatentsView } from './view.svelte';

/**
 * Patents remote (Svelte), exposed as `./mount`. The shell mounts it into a shadow
 * root: the full list on `/patents` (`page`), a short preview on the home page (`summary`).
 */
export const mount = defineRemote<CareerContentBundle>(async (el, ctx) => {
  const root = el.getRootNode();
  if (root instanceof ShadowRoot) adoptStyles(root, createShadowStyles(css));

  const view = new PatentsView(ctx.content);
  const component = ctx.view === 'summary' ? PatentsSummary : Patents;
  const app = mountSvelte(component, { target: el, props: { view } });

  // Deep links such as /patents#us12530268b2 scroll to that patent.
  const find = (id: string) =>
    [...el.querySelectorAll<HTMLElement>('[data-entity-id]')].find((n) => n.dataset['entityId'] === id);
  const hash = ctx.view === 'summary' ? '' : decodeURIComponent(location.hash.slice(1));
  if (hash) find(hash)?.scrollIntoView({ block: 'start' });

  // A cited patent (from the career agent, say) is highlighted and scrolled into view. Other entity types and
  // patents this view doesn't show are ignored.
  if (ctx.view !== 'summary') {
    ctx.bus.subscribe('entity:focus', ({ type, id }) => {
      if (type !== 'patent' || !view.content.patents.some((p) => p.id === id)) return;
      view.focused = id;
      flushSync();
      const reduce =
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      find(id)?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    });
  }

  return {
    async unmount() {
      await unmountSvelte(app);
    },
    update(next) {
      view.content = next.content;
    },
  };
});

export default mount;
