import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { CareerContentBundle } from '@befreeman/content';
import type { RenderEntry, ViewName } from '@befreeman/mfe-contract/render';

declare const __DIST_DIR__: string;

/** The built server-render entry, imported the way the release tool imports it. */
export async function builtEntry(): Promise<RenderEntry<CareerContentBundle> & { css: string }> {
  const mod = (await import(/* @vite-ignore */ pathToFileURL(`${__DIST_DIR__}/ssr/render.mjs`).href)) as {
    default: RenderEntry<CareerContentBundle>;
    css: string;
  };
  return Object.assign(mod.default, { css: mod.css });
}

export const route = (path: string, subPath = '') => ({ path, subPath, query: new URLSearchParams() });

/**
 * Render a view with the built entry in its own Node process, as the release tool does. Angular keeps its
 * platform and DOM adapter in globals, so a server render can't share a process with a client mount.
 */
export async function renderBuilt(
  view: ViewName,
  content: CareerContentBundle,
  path: string,
  subPath = '',
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'bf-ach-render-'));
  try {
    await writeFile(join(dir, 'content.json'), JSON.stringify(content));
    await writeFile(
      join(dir, 'run.mjs'),
      `import { readFileSync, writeFileSync } from 'node:fs';
       const { default: entry } = await import(${JSON.stringify(pathToFileURL(`${__DIST_DIR__}/ssr/render.mjs`).href)});
       const content = JSON.parse(readFileSync(new URL('./content.json', import.meta.url), 'utf8'));
       const route = { path: ${JSON.stringify(path)}, subPath: ${JSON.stringify(subPath)}, query: new URLSearchParams() };
       writeFileSync(new URL('./out.html', import.meta.url), await entry.render(${JSON.stringify(view)}, { content, route }));`,
    );
    await promisify(execFile)(process.execPath, [join(dir, 'run.mjs')]);
    return await readFile(join(dir, 'out.html'), 'utf8');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
