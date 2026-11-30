import { pathToFileURL } from 'node:url';
import type { CareerContentBundle } from '@befreeman/content';
import type { RenderEntry } from '@befreeman/mfe-contract/render';

declare const __DIST_DIR__: string;

/** The built server-render entry, imported the way the release tool imports it. */
export async function builtEntry(): Promise<RenderEntry<CareerContentBundle> & { css: string }> {
  const mod = (await import(/* @vite-ignore */ pathToFileURL(`${__DIST_DIR__}/ssr/render.mjs`).href)) as {
    default: RenderEntry<CareerContentBundle>;
    css: string;
  };
  return Object.assign(mod.default, { css: mod.css });
}

export const route = (path: string) => ({ path, subPath: '', query: new URLSearchParams() });
