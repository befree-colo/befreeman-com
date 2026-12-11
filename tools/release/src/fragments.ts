import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DeploymentManifest } from '@befreeman/mfe-contract/manifest';
import { REMOTE_REGISTRY, isRegisteredRemote } from '@befreeman/mfe-contract/registry';
import { fragmentEnvelope, fragmentKeyFor, isSubPath, remoteAssetUrl, viewRoute } from '@befreeman/mfe-contract/render';
import type { RenderEntry, ViewName } from '@befreeman/mfe-contract/render';
import { ReleaseError } from './errors';
import type { ArtifactStore, Stores } from './stores';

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
  const { summary } = mod.default.views;
  if (summary && summary.js !== 'never') throw new Error(`its summary view declares js "${summary.js}", but a summary must be "never"`);
  return mod.default;
}

/** A fragment the manifest calls for. */
interface Job {
  name: string;
  version: string;
  view: ViewName;
  subPath: string;
  key: string;
  entry: RenderEntry;
}

/**
 * Remote and content version pairs whose fragments are known to exist, per store; the value says whether the
 * remote had no server-render entry. Fragments are written once, so a pair never needs checking twice in a run.
 */
const ensured = new WeakMap<ArtifactStore, Map<string, { skipped: boolean }>>();

/** Run `task` over `items`, at most `limit` at a time. Stops starting new ones after a failure, then throws it. */
async function inParallel<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  let failure: { error: unknown } | null = null;
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined && !failure; item = queue.shift()) {
      try {
        await task(item);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, limit) }, worker));
  if (failure) throw (failure as { error: unknown }).error;
}

const describeView = (job: Pick<Job, 'view' | 'subPath'>) => (job.subPath ? `the ${job.view} view of "${job.subPath}"` : `the ${job.view} view`);

/**
 * Make sure a fragment exists for every view and sub-page of every remote-rendered remote in `manifest`,
 * rendered against the manifest's content. Missing fragments are rendered from the remote version's stored
 * entry and written once; existing ones are left alone. Throws a `render-failed` ReleaseError naming the
 * remote, version, content version, view, and sub-page if any fragment cannot be produced.
 *
 * Storage calls overlap up to the store's `concurrency`; rendering is one at a time.
 */
export async function ensureFragments(stores: Stores, manifest: DeploymentManifest, opts: { only?: string[] } = {}): Promise<EnsureResult> {
  const result: EnsureResult = { rendered: [], skipped: [] };
  const known = ensured.get(stores.artifacts) ?? new Map<string, { skipped: boolean }>();
  ensured.set(stores.artifacts, known);
  const limit = stores.artifacts.concurrency ?? 1;
  const contentVersion = manifest.content.version;
  const pair = (name: string, version: string) => `${name}@${version}/${contentVersion}`;
  const where = (name: string, version: string) => `${name}@${version} for content ${contentVersion}`;

  const pending: { name: string; version: string }[] = [];
  for (const [name, { version }] of Object.entries(manifest.remotes)) {
    if (opts.only && !opts.only.includes(name)) continue;
    const before = known.get(pair(name, version));
    if (!before) pending.push({ name, version });
    else if (before.skipped) result.skipped.push(name);
  }
  if (!pending.length) return result;

  const dir = await mkdtemp(join(tmpdir(), 'bf-ssr-'));
  try {
    const jobs: Job[] = [];
    const done = new Map<string, { skipped: boolean }>();
    let content: unknown;
    for (const { name, version } of pending) {
      let entry: RenderEntry | null;
      try {
        entry = await loadEntry(stores, name, version, dir);
      } catch (error) {
        throw new ReleaseError(`could not load the server-render entry of ${where(name, version)}: ${message(error)}`, 'render-failed');
      }
      done.set(pair(name, version), { skipped: !entry });
      if (!entry) {
        result.skipped.push(name);
        continue;
      }
      let subPaths: string[] = [];
      if (entry.subPaths) {
        try {
          content ??= await readContent(stores, manifest);
          subPaths = entry.subPaths(content);
        } catch (error) {
          throw new ReleaseError(`could not list the sub-pages of ${where(name, version)}: ${message(error)}`, 'render-failed');
        }
        const bad = subPaths.find((s) => !isSubPath(s));
        if (bad !== undefined) throw new ReleaseError(`${where(name, version)} lists an invalid sub-page "${bad}"`, 'render-failed');
      }
      for (const view of Object.keys(entry.views) as ViewName[]) {
        for (const subPath of view === 'page' ? ['', ...subPaths] : ['']) {
          jobs.push({ name, version, view, subPath, key: fragmentKeyFor(name, version, contentVersion, view, subPath), entry });
        }
      }
    }

    const missing = new Set<Job>();
    await inParallel(jobs, limit, async (job) => {
      if (!(await stores.artifacts.exists(job.key))) missing.add(job);
    });

    const writes: { job: Job; body: Uint8Array }[] = [];
    for (const job of jobs.filter((j) => missing.has(j))) {
      const { name, version, view, subPath, entry } = job;
      try {
        content ??= await readContent(stores, manifest);
        const page = isRegisteredRemote(name) ? REMOTE_REGISTRY[name].page : '/';
        const html = await entry.render(view, { content, route: viewRoute(page, view, subPath) });
        const styles = entry.styles.map((s) => remoteAssetUrl(name, version, s));
        writes.push({ job, body: encoder.encode(fragmentEnvelope({ name, version, view, js: entry.views[view]?.js ?? 'load', styles, html })) });
      } catch (error) {
        throw new ReleaseError(`could not render ${describeView(job)} of ${where(name, version)}: ${message(error)}`, 'render-failed');
      }
    }

    await inParallel(writes, limit, async ({ job, body }) => {
      try {
        await stores.artifacts.put(job.key, body, 'text/html; charset=utf-8');
      } catch (error) {
        throw new ReleaseError(`could not store ${describeView(job)} of ${where(job.name, job.version)}: ${message(error)}`, 'render-failed');
      }
      result.rendered.push(job.key);
    });
    for (const [key, value] of done) known.set(key, value);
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
