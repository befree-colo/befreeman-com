/**
 * Local edge emulator: serves the built shell, remotes, ui artifact, and content
 * bundle from ONE origin, generates /mfe-manifest.json from the local builds, and
 * applies the production CSP. Used by `pnpm serve:composed` and the e2e suite.
 *
 *   PORT=4300 tsx apps/e2e/src/compose-server.ts
 *
 * Remote-rendered remotes: fragments are rendered on demand from each remote's local
 * `ssr/render.mjs` (version `local` only) and filled into pre-rendered pages the way
 * the Worker does, using the shared `fillSlotsText`.
 *
 * The agent API (`/api/agent/*`) is a stand-in with a fake model: see `agent-standin.ts`.
 *
 * Env:
 *   BF_AGENT_STATE       the agent's simulated state (available, off, resting, rate-limited, error)
 *   BF_REMOTE_OVERRIDES  JSON object merged into manifest.remotes (e.g. point a remote at a missing entry,
 *                        or at a version other than `local`, which has no fragments)
 */
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REMOTE_REGISTRY } from '@befreeman/mfe-contract/registry';
import {
  fillSlotsText,
  fragmentEnvelope,
  isViewName,
  parseSlotsMeta,
  remoteAssetUrl,
  viewRoute,
  viewStyles,
} from '@befreeman/mfe-contract/render';
import type { RenderEntry, ViewName } from '@befreeman/mfe-contract/render';
import type { CareerContentBundle } from '@befreeman/content';
import { handleAgent } from './agent-standin';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env['PORT'] ?? 4300);

/** The Worker's policy: same-origin, except Turnstile, the agent's human check. */
export const CSP = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  'frame-src https://challenges.cloudflare.com',
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const REMOTES = Object.fromEntries(
  Object.entries(REMOTE_REGISTRY).map(([name, r]) => [name, { ...r, dir: r.dist.replace(/^dist\//, '') }]),
) as Record<
  keyof typeof REMOTE_REGISTRY,
  (typeof REMOTE_REGISTRY)[keyof typeof REMOTE_REGISTRY] & { dir: string }
>;

function localManifest() {
  const latest = JSON.parse(readFileSync(join(DIST, 'libs/content/content.latest.json'), 'utf8')) as {
    version: string;
    file: string;
  };
  const remotes: Record<string, unknown> = {};
  for (const [name, r] of Object.entries(REMOTES)) {
    if (!existsSync(join(DIST, r.dir, 'remoteEntry.js'))) continue;
    remotes[name] = {
      version: 'local',
      entry: `/remotes/${name}/local/remoteEntry.js`,
      type: r.type,
      scope: r.scope,
      framework: r.framework,
    };
  }
  const overrides = process.env['BF_REMOTE_OVERRIDES']
    ? (JSON.parse(process.env['BF_REMOTE_OVERRIDES']) as object)
    : {};
  return {
    v: 1,
    shell: { version: 'local' },
    content: { version: latest.version, url: `/content/${latest.file}` },
    ui: { version: 'local', entry: '/ui/local/ui.js' },
    remotes: { ...remotes, ...overrides },
  };
}

/** The live content bundle, as the agent's corpus is built from it. */
async function liveContent(): Promise<CareerContentBundle> {
  const manifest = localManifest();
  return JSON.parse(
    await readFile(join(DIST, 'libs/content', manifest.content.url.replace(/^\/content\//, '')), 'utf8'),
  ) as CareerContentBundle;
}

const entries = new Map<string, Promise<RenderEntry | null>>();
const fragments = new Map<string, Promise<string | null>>();

/** A local remote's server-render entry, or null when it has none. */
function renderEntry(name: string): Promise<RenderEntry | null> {
  let entry = entries.get(name);
  if (!entry) {
    const r = REMOTES[name as keyof typeof REMOTES];
    const file = r ? join(DIST, r.dir, 'ssr/render.mjs') : null;
    entry =
      file && existsSync(file)
        ? import(pathToFileURL(file).href).then((m: { default: RenderEntry }) => m.default)
        : Promise.resolve(null);
    entries.set(name, entry);
  }
  return entry;
}

/** Render a fragment exactly as the release tool stores it; only the `local` build of the live content exists. */
function renderFragment(
  name: string,
  version: string,
  contentVersion: string,
  view: ViewName,
  subPath = '',
): Promise<string | null> {
  const key = `${name}/${version}/${contentVersion}/${view}/${subPath}`;
  let out = fragments.get(key);
  if (!out) {
    out = (async () => {
      const manifest = localManifest();
      if (version !== 'local' || contentVersion !== manifest.content.version) return null;
      const entry = await renderEntry(name);
      const spec = entry?.views[view];
      if (!entry || !spec) return null;
      const content = JSON.parse(
        await readFile(join(DIST, 'libs/content', manifest.content.url.replace(/^\/content\//, '')), 'utf8'),
      ) as unknown;
      if (subPath && !entry.subPaths?.(content).includes(subPath)) return null;
      const page = name in REMOTES ? REMOTES[name as keyof typeof REMOTES].page : '/';
      const html = await entry.render(view, { content, route: viewRoute(page, view, subPath) });
      return fragmentEnvelope({
        name,
        version,
        view,
        js: spec.js,
        styles: viewStyles(entry, view).map((s) => remoteAssetUrl(name, version, s)),
        html,
      });
    })();
    fragments.set(key, out);
  }
  return out;
}

/** Fill a pre-rendered page's remote-rendered slots under the local manifest; reports misses like the Worker. */
async function fillPage(html: string, path: string): Promise<{ html: string; missing: string[] }> {
  const slots = parseSlotsMeta(html);
  if (!slots.length) return { html, missing: [] };
  const manifest = localManifest();
  const found = new Map<string, string>();
  const missing: string[] = [];
  for (const { name, view, subPath } of slots) {
    const remote = manifest.remotes[name] as { version?: string } | undefined;
    const fragment = remote?.version
      ? await renderFragment(name, remote.version, manifest.content.version, view, subPath)
      : null;
    if (fragment) found.set(`${name}/${view}`, fragment);
    else {
      missing.push(`${name}/${view}${subPath && `/${subPath}`}`);
      const miss = {
        event: 'fragment-missing',
        remote: name,
        version: remote?.version ?? null,
        content: manifest.content.version,
        view,
        ...(subPath ? { subPath } : {}),
        path,
      };
      console.error(JSON.stringify(miss));
    }
  }
  return { html: fillSlotsText(html, found), missing };
}

async function sendPage(res: ServerResponse, file: string, path: string, status = 200) {
  const filled = await fillPage(await readFile(file, 'utf8'), path);
  res.writeHead(status, {
    'content-type': TYPES['.html'] ?? 'text/html',
    'cache-control': 'no-cache',
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
    ...(filled.missing.length ? { 'x-bf-fragment-missing': filled.missing.join(',') } : {}),
  });
  res.end(filled.html);
}

/**
 * Versioned assets are immutable in production, but the local builds all share the version `local` and change
 * on every rebuild, so the browser must revalidate them or it keeps running a stale remote.
 */
const IMMUTABLE = 'public, max-age=31536000, immutable';
const cacheFor = (version: string | undefined) => (version === 'local' ? 'no-cache' : IMMUTABLE);

async function sendFile(res: ServerResponse, file: string, status = 200, cache = 'no-cache') {
  const body = await readFile(file);
  res.writeHead(status, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': cache,
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

async function isFile(p: string) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

/** Resolve `rel` under `base`, refusing path traversal. */
function within(base: string, rel: string): string | null {
  const full = resolve(base, normalize(rel).replace(/^([/\\])+/, ''));
  return full.startsWith(resolve(base)) ? full : null;
}

export async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://local');
  const path = decodeURIComponent(url.pathname);
  try {
    if (path === '/mfe-manifest.json') {
      res.writeHead(200, {
        'content-type': TYPES['.json'] ?? 'application/json',
        'cache-control': 'no-cache',
        'content-security-policy': CSP,
      });
      return void res.end(JSON.stringify(localManifest()));
    }
    if (await handleAgent(req, res, path, liveContent)) return;
    let m = /^\/remotes\/([a-z-]+)\/([^/]+)\/(.+)$/.exec(path);
    if (m) {
      const r = REMOTES[m[1] as keyof typeof REMOTES];
      const file = r && within(join(DIST, r.dir), m[3] ?? '');
      if (file && (await isFile(file))) return sendFile(res, file, 200, cacheFor(m[2]));
      res.writeHead(404).end('remote asset not found');
      return;
    }
    m = /^\/ui\/([^/]+)\/(.+)$/.exec(path);
    if (m) {
      const file = within(join(DIST, 'libs/ui-components'), m[2] ?? '');
      if (file && (await isFile(file))) return sendFile(res, file, 200, cacheFor(m[1]));
      res.writeHead(404).end('ui asset not found');
      return;
    }
    m =
      /^\/fragments\/([a-z][a-z0-9-]*)\/([^/]+)\/([^/]+)\/(summary|page|panel)(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?\.html$/.exec(
        path,
      );
    if (m) {
      const view = m[4];
      const html = isViewName(view)
        ? await renderFragment(m[1] ?? '', m[2] ?? '', m[3] ?? '', view, m[5])
        : null;
      if (!html) return void res.writeHead(404, { 'cache-control': 'no-store' }).end('fragment not found');
      res.writeHead(200, {
        'content-type': TYPES['.html'] ?? 'text/html',
        'cache-control': cacheFor(m[2]),
        'content-security-policy': CSP,
      });
      return void res.end(html);
    }
    m = /^\/content\/(.+)$/.exec(path);
    if (m) {
      const file = within(join(DIST, 'libs/content'), m[1] ?? '');
      if (file && (await isFile(file))) return sendFile(res, file, 200, IMMUTABLE);
      res.writeHead(404).end('content not found');
      return;
    }
    // Shell: static files, then pre-rendered pages, then 404.html (or the SPA index in dev).
    const shellDir = join(DIST, 'apps/shell');
    const asset = within(shellDir, path);
    if (asset && extname(path) && (await isFile(asset))) return sendFile(res, asset);
    const page = within(shellDir, join(path, 'index.html'));
    if (page && (await isFile(page))) return sendPage(res, page, path);
    const notFound = join(shellDir, '404.html');
    if (await isFile(notFound)) return sendPage(res, notFound, path, 404);
    return sendPage(res, join(shellDir, 'index.html'), path);
  } catch (error) {
    res.writeHead(500).end(String(error));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  createServer((req, res) => void handle(req, res)).listen(PORT, () => {
    console.log(`composed site on http://localhost:${PORT}`);
  });
}
