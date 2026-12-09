/**
 * Server-render entry, built to `ssr/render.mjs` (self-contained ESM). The release
 * tool imports it in plain Node to render this version's views against a content
 * bundle; the Worker then streams the fragments into the page.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import type { CareerContentBundle } from '@befreeman/content';
import type { EventBus } from '@befreeman/mfe-contract';
import type { RenderEntry } from '@befreeman/mfe-contract/render';
import cssText from './styles.css?inline';
import { SkillsApp } from './SkillsApp';
import { SkillsSummary } from './SkillsSummary';

/** The compiled stylesheet; the build writes it to `styles.css` beside `ssr/`. */
export const css: string = cssText;

/** A bus that does nothing: on the server no other remote listens. */
const silentBus: EventBus = { publish: () => false, subscribe: () => () => undefined };

const entry: RenderEntry<CareerContentBundle> = {
  views: { summary: { js: 'never' }, page: { js: 'visible' } },
  styles: ['styles.css'],
  render(view, { content }) {
    // Static markup: the shell replaces it with a fresh client mount, so React's hydration markers aren't needed.
    return renderToStaticMarkup(
      view === 'summary' ? (
        <SkillsSummary content={content} />
      ) : (
        <SkillsApp content={content} bus={silentBus} initialTheme="light" initialSelected={null} />
      ),
    );
  },
};

export const { views, styles, render } = entry;
export default entry;
