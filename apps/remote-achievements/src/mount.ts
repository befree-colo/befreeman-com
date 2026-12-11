import { provideZonelessChangeDetection } from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import type { CareerContentBundle } from '@befreeman/content';
import { adoptStyles, createShadowStyles } from '@befreeman/design-system';
import { defineRemote } from '@befreeman/mfe-contract';
import css from './styles.css?inline';
import { AppComponent } from './app/app.component';
import { AchievementsStore, STORE } from './app/store';

/**
 * Achievements remote (Angular, zoneless), exposed as `./mount`: the list and each achievement under
 * `/achievements` (`page`), and the featured ones on the home page (`summary`).
 */
export const mount = defineRemote<CareerContentBundle>(async (el, ctx) => {
  const root = el.getRootNode();
  if (root instanceof ShadowRoot) adoptStyles(root, createShadowStyles(css));

  // Taking over server-rendered markup: it is already on screen, so don't animate it in again.
  const takingOver = root instanceof ShadowRoot && root.querySelector('[data-ssr]') !== null;
  const store = new AchievementsStore(ctx.bus, { entrance: !takingOver });
  store.apply(ctx);

  const appRef = await createApplication({
    providers: [provideZonelessChangeDetection(), { provide: STORE, useValue: store }],
  });
  const host = document.createElement('bf-achievements-root');
  el.append(host);
  appRef.bootstrap(AppComponent, host);

  return {
    async unmount() {
      store.dispose();
      appRef.destroy();
      host.remove();
    },
    update(next) {
      store.apply(next);
    },
  };
});

export default mount;
