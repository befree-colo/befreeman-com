/**
 * Server-render entry, built to `ssr/render.mjs` (self-contained ESM). The release tool imports it in plain Node
 * to render this version's views against a content bundle; the Worker then streams the fragments into the page.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import type { CareerContentBundle } from '@befreeman/content';
import type { RenderEntry } from '@befreeman/mfe-contract/render';
import cssText from './styles.css?inline';
import { AskPageStatic } from './AskPage';
import { LAUNCHER_CSS, LauncherLink } from './Panel';

/** The compiled stylesheet; the build writes it to `styles.css` beside `ssr/`. */
export const css: string = cssText;

const entry: RenderEntry<CareerContentBundle> = {
  // The panel is a link to /ask until the visitor activates it; only then does this remote's JavaScript load. It is
  // on every page, so it links no stylesheet: its few rules are inline.
  views: { panel: { js: 'interaction', styles: [] }, page: { js: 'visible' } },
  styles: ['styles.css'],
  render(view, { content }) {
    if (view === 'summary') throw new Error('the agent remote has no summary view');
    if (view === 'panel') return `<style>${LAUNCHER_CSS}</style>${renderToStaticMarkup(<LauncherLink />)}`;
    return renderToStaticMarkup(<AskPageStatic name={content.profile.name} />);
  },
};

export const { views, styles, render } = entry;
export default entry;
