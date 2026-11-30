/**
 * Server-render entry, built to `ssr/render.mjs` (self-contained ESM). The release
 * tool imports it in plain Node to render this version's views against a content
 * bundle; the Worker then streams the fragments into the page.
 */
import { render as renderSvelte } from 'svelte/server';
import type { CareerContentBundle } from '@befreeman/content';
import type { RenderEntry } from '@befreeman/mfe-contract/render';
import cssText from './styles.css?inline';
import Patents from './Patents.svelte';
import PatentsSummary from './PatentsSummary.svelte';
import { PatentsView } from './view.svelte';

/** The compiled stylesheet; the build writes it to `styles.css` beside `ssr/`. */
export const css: string = cssText;

const entry: RenderEntry<CareerContentBundle> = {
  views: { summary: { js: 'never' }, page: { js: 'visible' } },
  styles: ['styles.css'],
  render(view, { content }) {
    const component = view === 'summary' ? PatentsSummary : Patents;
    return renderSvelte(component, { props: { view: new PatentsView(content) } }).body;
  },
};

export const { views, styles, render } = entry;
export default entry;
