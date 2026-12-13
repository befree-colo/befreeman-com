import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { CareerContentBundle } from '@befreeman/content';
import { adoptStyles, createShadowStyles } from '@befreeman/design-system';
import { defineRemote } from '@befreeman/mfe-contract';
import css from './styles.css?inline';
import { AskPage } from './AskPage';
import { Panel } from './Panel';
import { conversation } from './store';

/**
 * Career agent remote (React), exposed as `./mount`. The shell mounts it into a shadow root in two places: the
 * site-wide `panel` slot (once, on the visitor's first activation of the launcher, with `activated` set), and
 * the `/ask` page (`page`). Both share one conversation.
 */
export const mount = defineRemote<CareerContentBundle>(async (el, ctx) => {
  const root = el.getRootNode();
  if (root instanceof ShadowRoot) adoptStyles(root, createShadowStyles(css));

  const store = conversation();
  if (ctx.view === 'panel' && ctx.activated) store.setOpen(true);

  const reactRoot = createRoot(el);
  const render = (c: typeof ctx) =>
    reactRoot.render(
      c.view === 'panel' ? (
        <Panel store={store} bus={c.bus} initialPath={c.route.path} />
      ) : (
        <AskPage name={c.content.profile.name} store={store} bus={c.bus} />
      ),
    );
  flushSync(() => render(ctx));

  return {
    async unmount() {
      reactRoot.unmount();
    },
    update(next) {
      render(next);
    },
  };
});

export default mount;
