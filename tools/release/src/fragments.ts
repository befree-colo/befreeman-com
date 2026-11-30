import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DeploymentManifest } from '@befreeman/mfe-contract/manifest';
import { REMOTE_REGISTRY, isRegisteredRemote } from '@befreeman/mfe-contract/registry';
import { fragmentEnvelope, fragmentKey, remoteAssetUrl } from '@befreeman/mfe-contract/render';
import type { RenderEntry, ViewName } from '@befreeman/mfe-contract/render';
import { ReleaseError } from './errors';
import type { Stores } from './stores';

/** Where a remote version keeps its server-render entry. */
export const renderEntryKey = (name: string, version: string) => `remotes/${name}/${version}/ssr/render.mjs`;

export interface EnsureResult {
  /** Fragment keys written by this call. */
  rendered: string[];
  /** Remotes in the manifest with no server-render entry (rendered client-side). */
  skipped: string[];
}

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/** Import a stored server-render entry from a temp file (never from a URL). */
async function loadEntry(stores: Stores, name: string, version: string, dir: string): Promise<RenderEntry | null> {
  const bytes = await stores.artifacts.get(renderEntryKey(name, version));
  if (!bytes) return null;
  const file = join(dir, `${name}-${version}.mjs`);
  await writeFile(file, bytes);
  const mod = (await import(pathToFileURL(file).href)) as { default?: RenderEntry };
  if (!mod.default || typeof mod.default.render !== 'function' || !mod.default.views) {
    throw new Error('ssr/render.mjs does not export a RenderEntry as its default export');
  }
  return mod.default;
}

function routeFor(name: string, view: ViewName) {
  const path = view === 'summary' || !isRegisteredRemote(name) ? '/' : REMOTE_REGISTRY[name].page;
  return { path, subPath: '', query: new URLSearchParams() };
}

/**
 * Make sure a fragment exists for every view of every remote-rendered remote in
 * `manifest`, rendered against the manifest's content. Missing fragments are
 * rendered from the remote version's stored entry and written once; existing ones
 * are left alone. Throws a `render-failed` ReleaseError naming the remote, version,
 * content version, and view if any fragment cannot be produced.
 */
export async function ensureFragments(stores: Stores, manifest: DeploymentManifest, opts: { only?: string[] } = {}): Promise<EnsureResult> {
  const result: EnsureResult = { rendered: [], skipped: [] };
  const names = Object.keys(manifest.remotes).filter((n) => !opts.only || opts.only.includes(n));
  if (!names.length) return result;
  const dir = await mkdtemp(join(tmpdir(), 'bf-ssr-'));
  let content: unknown;
  try {
    for (const [name, remote] of Object.entries(manifest.remotes)) {
      if (!names.includes(name)) continue;
      const { version } = remote;
      const where = `${name}@${version} for content ${manifest.content.version}`;
      let entry: RenderEntry | null;
      try {
        entry = await loadEntry(stores, name, version, dir);
      } catch (error) {
        throw new ReleaseError(`could not load the server-render entry of ${where}: ${message(error)}`, 'render-failed');
      }
      if (!entry) {
        result.skipped.push(name);
        continue;
      }
      for (const [view, spec] of Object.entries(entry.views) as [ViewName, { js: 'never' | 'visible' | 'load' }][]) {
        const key = fragmentKey(manifest, name, view);
        if (!key || (await stores.artifacts.exists(key))) continue;
        try {
          content ??= await readContent(stores, manifest);
          const html = await entry.render(view, { content, route: routeFor(name, view) });
          const styles = entry.styles.map((s) => remoteAssetUrl(name, version, s));
          const body = fragmentEnvelope({ name, version, view, js: spec.js, styles, html });
          await stores.artifacts.put(key, encoder.encode(body), 'text/html; charset=utf-8');
          result.rendered.push(key);
        } catch (error) {
          throw new ReleaseError(`could not render the ${view} view of ${where}: ${message(error)}`, 'render-failed');
        }
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return result;
}

async function readContent(stores: Stores, manifest: DeploymentManifest): Promise<unknown> {
  const bytes = await stores.artifacts.get(manifest.content.url.replace(/^\//, ''));
  if (!bytes) throw new Error(`content ${manifest.content.version} is not in storage`);
  return JSON.parse(decoder.decode(bytes));
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
