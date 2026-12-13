/**
 * Server-render entry, built to `ssr/render.mjs` (self-contained ESM). The release tool imports it in plain Node
 * to render this version's views against a content bundle; the Worker then streams the fragments into the page.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import type { CareerContentBundle } from '@befreeman/content';
import type { RenderEntry } from '@befreeman/mfe-contract/render';
import cssText from './styles.css?inline';
import { AskPageStatic } from './AskPage';
import { LauncherLink } from './Panel';

/** The compiled stylesheet; the build writes it to `styles.css` beside `ssr/`. */
export const css: string = cssText;

const entry: RenderEntry<CareerContentBundle> = {
  // The panel is a link to /ask until the visitor activates it; only then does this remote's JavaScript load.
  views: { panel: { js: 'interaction' }, page: { js: 'visible' } },
  styles: ['styles.css'],
  render(view, { content }) {
    if (view === 'summary') throw new Error('the agent remote has no summary view');
    return renderToStaticMarkup(view === 'panel' ? <LauncherLink /> : <AskPageStatic name={content.profile.name} />);
  },
};

export const { views, styles, render } = entry;
export default entry;
