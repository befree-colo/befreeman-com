import type { DeploymentManifest } from '@befreeman/mfe-contract/manifest';
import { fragmentKey, parseSlotsMeta, stylesheetPreloads } from '@befreeman/mfe-contract/render';
import type { Env } from './env';
import { applyPreview, etagFor, previewParams, readLiveManifest } from './manifest';

/** Cache API namespace for fragment reads (fragments are immutable, so they never go stale). */
const CACHE_ORIGIN = 'https://fragments.befreeman.internal/';

async function readFragment(env: Env, key: string): Promise<string | null> {
  const cache = typeof caches === 'undefined' ? null : caches.default;
  const cacheKey = new Request(CACHE_ORIGIN + key);
  const hit = await cache?.match(cacheKey);
  if (hit) return hit.text();
  const object = await env.ARTIFACTS.get(key);
  if (!object) return null;
  const html = await object.text();
  await cache?.put(
    cacheKey,
    new Response(html, { headers: { 'cache-control': 'public, max-age=31536000, immutable' } }),
  );
  return html;
}

export interface FilledPage {
  html: string;
  /** `name/view` (or `name/page/<sub-page>`) of each slot whose fragment was missing. */
  missing: string[];
  /** True when the page was rendered under a signed preview (must not be shared-cached). */
  preview: boolean;
}

/**
 * Fill each empty remote-rendered slot on `html` with its fragment under the
 * request's manifest (live, or with a valid signed preview applied), and preload
 * every stylesheet those fragments link. Returns null when the page has no such
 * slots (it is then served unchanged) or there is no live manifest.
 */
export async function fillSlots(request: Request, env: Env, html: string): Promise<FilledPage | null> {
  const slots = parseSlotsMeta(html);
  if (!slots.length) return null;
  const live = await readLiveManifest(env);
  if (!live) return null;
  const applied = await applyPreview(env, live, previewParams(request));
  const manifest: DeploymentManifest = applied.manifest;

  const found = new Map<string, string>();
  const missing: string[] = [];
  await Promise.all(
    slots.map(async ({ name, view, subPath }) => {
      const key = fragmentKey(manifest, name, view, subPath);
      const fragment = key ? await readFragment(env, key) : null;
      if (fragment) found.set(`${name}/${view}`, fragment);
      else {
        missing.push(`${name}/${view}${subPath && `/${subPath}`}`);
        console.error(
          JSON.stringify({
            event: 'fragment-missing',
            remote: name,
            version: manifest.remotes[name]?.version ?? null,
            content: manifest.content.version,
            view,
            ...(subPath ? { subPath } : {}),
            path: new URL(request.url).pathname,
          }),
        );
      }
    }),
  );

  const out = await rewriteSlots(html, found);
  return { html: out, missing: missing.sort(), preview: applied.status === 'applied' };
}

/**
 * Stream `html` through HTMLRewriter: each empty `[data-slot][data-view]` gets its
 * fragment (keyed `name/view`), and `<head>` gets the stylesheet preloads. The local
 * compose server does the same with `fillSlotsText`; a shared fixture test keeps
 * the two identical.
 */
export async function rewriteSlots(html: string, fragments: Map<string, string>): Promise<string> {
  const preloads = stylesheetPreloads(fragments.values());
  return new HTMLRewriter()
    .on('head', {
      element(el) {
        if (preloads) el.append(preloads, { html: true });
      },
    })
    .on('[data-slot][data-view]', {
      element(el) {
        const fragment = fragments.get(`${el.getAttribute('data-slot')}/${el.getAttribute('data-view')}`);
        if (fragment) el.setInnerContent(fragment, { html: true });
      },
    })
    .transform(new Response(html))
    .text();
}

/**
 * Serve a pre-rendered page: pages with remote-rendered slots are filled per request
 * and revalidated by an ETag over the filled HTML; every other page passes through.
 */
export async function servePage(request: Request, env: Env, res: Response): Promise<Response> {
  if (!(res.headers.get('content-type') ?? '').includes('text/html') || !res.body) return res;
  const html = await res.text();
  const filled = await fillSlots(request, env, html);
  const headers = new Headers(res.headers);
  if (!filled)
    return new Response(request.method === 'HEAD' ? null : html, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });

  const etag = await etagFor(filled.html);
  headers.delete('content-length');
  headers.set('etag', etag);
  headers.set('cache-control', filled.preview ? 'private, no-store' : 'no-cache');
  if (filled.missing.length) headers.set('x-bf-fragment-missing', filled.missing.join(','));
  if (!filled.preview && res.status === 200 && request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(request.method === 'HEAD' ? null : filled.html, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}
