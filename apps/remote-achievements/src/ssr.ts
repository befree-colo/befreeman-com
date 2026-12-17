/**
 * Server-render entry, built to `ssr/render.mjs` (self-contained ESM). The release tool imports it in plain
 * Node to render this version's views against a content bundle; the Worker then streams the fragments into
 * the page.
 */
import { ErrorHandler, provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideServerRendering, renderApplication } from '@angular/platform-server';
import type { CareerContentBundle } from '@befreeman/content';
import type { RenderEntry, RenderInput, ViewName } from '@befreeman/mfe-contract/render';
import cssText from './styles.css?inline';
import { AppComponent } from './app/app.component';
import { STORE, createServerStore } from './app/store';

/** The compiled stylesheet; the build writes it to `styles.css` beside `ssr/`. */
export const css: string = cssText;

/** Angular checks the render URL's host; nothing is ever requested from it. */
const HOST = 'befreeman.internal';
const ROOT = 'bf-achievements-root';

async function renderView(
  view: ViewName,
  { content, route }: RenderInput<CareerContentBundle>,
): Promise<string> {
  if (view === 'panel') throw new Error('the achievements remote has no panel view');
  // Angular reports a template error and still returns the half-rendered page. Collect errors and fail instead,
  // so a release never stores broken markup.
  const errors: unknown[] = [];
  const providers = [
    {
      provide: ErrorHandler,
      useValue: { handleError: (error: unknown) => void errors.push(error) } satisfies ErrorHandler,
    },
    provideZonelessChangeDetection(),
    provideServerRendering(),
    { provide: STORE, useValue: createServerStore(content, view, route) },
  ];
  const page = await renderApplication(
    (context) => bootstrapApplication(AppComponent, { providers }, context),
    {
      document: `<!doctype html><html><head></head><body><${ROOT}></${ROOT}></body></html>`,
      url: `https://${HOST}${route.path}`,
      allowedHosts: [HOST],
    },
  );
  if (errors.length) throw errors[0];
  // Angular returns a whole document; the fragment needs only the app's root element.
  const start = page.indexOf(`<${ROOT}`);
  const end = page.lastIndexOf(`</${ROOT}>`);
  if (start < 0 || end < 0) throw new Error(`the ${view} view rendered no <${ROOT}>`);
  return page.slice(start, end + `</${ROOT}>`.length);
}

/** Angular allows one server platform at a time, so overlapping renders wait for each other. */
let queue: Promise<unknown> = Promise.resolve();

const entry: RenderEntry<CareerContentBundle> = {
  views: { summary: { js: 'never' }, page: { js: 'visible' } },
  styles: ['styles.css'],
  subPaths: (content) => content.achievements.map((a) => a.id),
  render(view, input) {
    const next = queue.then(() => renderView(view, input));
    queue = next.catch(() => undefined);
    return next;
  },
};

export const { views, styles, subPaths, render } = entry;
export default entry;
