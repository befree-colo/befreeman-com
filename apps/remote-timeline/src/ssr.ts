/**
 * Server-render entry, built to `ssr/render.mjs` (self-contained ESM). The release
 * tool imports it in plain Node to render this version's views against a content
 * bundle; the Worker then streams the fragments into the page.
 */
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import type { CareerContentBundle } from '@befreeman/content';
import type { RenderEntry } from '@befreeman/mfe-contract/render';
import cssText from './styles.css?inline';
import Timeline from './components/Timeline.vue';
import TimelineSummary from './components/TimelineSummary.vue';
import { STORE, createServerStore } from './store';

/** The compiled stylesheet; the build writes it to `styles.css` beside `ssr/`. */
export const css: string = cssText;

const entry: RenderEntry<CareerContentBundle> = {
  views: { summary: { js: 'never' }, page: { js: 'visible' } },
  styles: ['styles.css'],
  async render(view, { content, route }) {
    const app = createSSRApp(view === 'summary' ? TimelineSummary : Timeline);
    app.config.compilerOptions.isCustomElement = (tag) => tag.startsWith('bf-');
    app.provide(STORE, createServerStore(content, route.path));
    return renderToString(app);
  },
};

export const { views, styles, render } = entry;
export default entry;
