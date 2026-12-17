import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { CareerContentBundle } from '@befreeman/content';
import { adoptStyles, createShadowStyles } from '@befreeman/design-system';
import { defineRemote } from '@befreeman/mfe-contract';
import css from './styles.css?inline';
import { SkillsApp } from './SkillsApp';
import { SkillsSummary } from './SkillsSummary';

/**
 * Skills remote (React), exposed as `./mount`. The shell mounts it into a shadow root: the
 * interactive radar on `/skills` (`page`), a short preview on the home page (`summary`).
 */
export const mount = defineRemote<CareerContentBundle>(async (el, ctx) => {
  const root = el.getRootNode();
  if (root instanceof ShadowRoot) adoptStyles(root, createShadowStyles(css));

  // Deep links such as /skills#<skill-id> preselect that skill.
  const hash = decodeURIComponent(location.hash.slice(1));
  const initialSelected =
    ctx.view !== 'summary' && ctx.content.skills.some((s) => s.id === hash) ? hash : null;

  const reactRoot = createRoot(el);
  const render = (c: typeof ctx) =>
    reactRoot.render(
      c.view === 'summary' ? (
        <SkillsSummary content={c.content} />
      ) : (
        <SkillsApp content={c.content} bus={c.bus} initialTheme={c.theme} initialSelected={initialSelected} />
      ),
    );
  // Commit the first render before resolving: React renders asynchronously, and the shell hides the
  // pre-rendered fallback as soon as mount resolves, so an uncommitted root would collapse the slot for a frame.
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
