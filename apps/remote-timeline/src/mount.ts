import { createApp } from 'vue';
import type { CareerContentBundle } from '@befreeman/content';
import { adoptStyles, createShadowStyles } from '@befreeman/design-system';
import { defineRemote } from '@befreeman/mfe-contract';
import css from './styles.css?inline';
import Timeline from './components/Timeline.vue';
import TimelineSummary from './components/TimelineSummary.vue';
import { STORE, createTimelineStore } from './store';

/**
 * Career timeline remote (Vue), exposed as `./mount`. The shell mounts it into a shadow root: the
 * interactive timeline on `/timeline` (`page`), a short preview on the home page (`summary`).
 */
export const mount = defineRemote<CareerContentBundle>(async (el, ctx) => {
  const root = el.getRootNode();
  if (root instanceof ShadowRoot) adoptStyles(root, createShadowStyles(css));

  // Taking over server-rendered markup: the cards are already on screen, so don't animate them in again.
  const takingOver = root instanceof ShadowRoot && root.querySelector('[data-ssr]') !== null;
  const store = createTimelineStore(ctx, { entrance: !takingOver });
  // Deep links such as /timeline#<role-id> focus that role.
  const hash = ctx.view === 'summary' ? '' : decodeURIComponent(location.hash.slice(1));
  if (hash) store.focusRole(hash);

  const app = createApp(ctx.view === 'summary' ? TimelineSummary : Timeline);
  app.config.compilerOptions.isCustomElement = (tag) => tag.startsWith('bf-');
  app.provide(STORE, store);
  app.mount(el);

  return {
    async unmount() {
      store.dispose();
      app.unmount();
    },
    update(next) {
      store.apply(next);
    },
  };
});

export default mount;
