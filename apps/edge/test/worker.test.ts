import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signPreview } from '@befreeman/mfe-contract/preview';
import type { DeploymentManifest } from '@befreeman/mfe-contract/manifest';
import worker from '../src/index';
import type { Env } from '../src/env';
import { LIVE_MANIFEST_KEY } from '../src/env';

const ORIGIN = 'https://befreeman.com';
const live: DeploymentManifest = {
  v: 1,
  shell: { version: 's1' },
  content: { version: 'c1', url: '/content/content.c1.json' },
  ui: { version: 'u1', entry: '/ui/u1/ui.js' },
  remotes: {
    timeline: {
      version: '1.0.0-a',
      entry: '/remotes/timeline/1.0.0-a/remoteEntry.js',
      type: 'module',
      scope: 'bf_timeline',
      framework: 'vue',
    },
    skills: {
      version: '1.0.0-a',
      entry: '/remotes/skills/1.0.0-a/remoteEntry.js',
      type: 'script',
      scope: 'bf_skills',
      framework: 'react',
    },
    patents: {
      version: '1.0.0-p',
      entry: '/remotes/patents/1.0.0-p/remoteEntry.js',
      type: 'module',
      scope: 'bf_patents',
      framework: 'svelte',
    },
  },
};

const SLOT_PAGE =
  '<!doctype html><html><head><title>Patents</title><meta name="bf-slots" content="patents:page"></head>' +
  '<body><main><div class="bf-slot" data-slot="patents" data-view="page"></div></main></body></html>';
const HOME_PAGE =
  '<!doctype html><html><head><title>Home</title><meta name="bf-slots" content="patents:summary"></head>' +
  '<body><main><section id="timeline"><div class="bf-slot" data-slot="timeline" data-view="summary"></div></section>' +
  '<div class="bf-slot" data-slot="patents" data-view="summary"></div></main></body></html>';
const fragmentFor = (version: string, view: string, body: string) =>
  `<div class="bf-remote-host" data-remote="patents" data-version="${version}" data-view="${view}" data-js="visible">` +
  `<template shadowrootmode="open"><link rel="stylesheet" href="/remotes/patents/${version}/styles.css">` +
  `<div class="bf-remote-root" data-ssr>${body}</div></template></div>`;

const DETAIL_PAGE = SLOT_PAGE.replace('content="patents:page"', 'content="patents:page/us-123"');

const assets = {
  fetch: async (req: Request) => {
    const path = new URL(req.url).pathname;
    if (path === '/' || path === '/skills')
      return new Response('<!doctype html><title>page</title>', { headers: { 'content-type': 'text/html' } });
    if (path === '/patents')
      return new Response(SLOT_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (path === '/patents/us-123')
      return new Response(DETAIL_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (path === '/home-with-preview')
      return new Response(HOME_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    return new Response('<!doctype html><title>404</title>', {
      status: 404,
      headers: { 'content-type': 'text/html' },
    });
  },
} as unknown as Fetcher;

// Explicit secret: a developer's local .dev.vars must not change test outcomes.
const testEnv = (): Env => ({ ...(env as unknown as Env), ASSETS: assets, PREVIEW_SECRET: 'test-secret' });
const call = (path: string, init?: RequestInit) =>
  worker.fetch(new Request(`${ORIGIN}${path}`, init), testEnv());

beforeEach(async () => {
  await env.MANIFESTS.put(LIVE_MANIFEST_KEY, JSON.stringify(live));
  await env.ARTIFACTS.put('remotes/timeline/1.0.0-a/remoteEntry.js', 'export const a = 1;');
  await env.ARTIFACTS.put('remotes/timeline/1.1.0-b/remoteEntry.js', 'export const b = 2;');
  await env.ARTIFACTS.put('ui/u2/ui.js', 'export {};');
  await env.ARTIFACTS.put('remotes/patents/0.0.0-p1/remoteEntry.js', 'export const p = 1;');
  await env.ARTIFACTS.put('content/content.c1.json', '{"version":"c1"}', {
    httpMetadata: { contentType: 'application/json' },
  });
});

describe('static assets (shell + pre-rendered pages)', () => {
  it('serves pages with the CSP and security headers', async () => {
    const res = await call('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('passes through the 404 page with its status', async () => {
    const res = await call('/nope');
    expect(res.status).toBe(404);
    expect(await res.text()).toContain('404');
  });

  it('rejects non-GET methods', async () => {
    expect((await call('/', { method: 'POST' })).status).toBe(405);
  });
});

describe('/mfe-manifest.json', () => {
  it('serves the live manifest from KV with no-cache and an ETag', async () => {
    const res = await call('/mfe-manifest.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(res.headers.get('etag')).toMatch(/^"[0-9a-f]{24}"$/);
    expect(await res.json()).toEqual(live);
  });

  it('answers 304 when the ETag matches', async () => {
    const etag = (await call('/mfe-manifest.json')).headers.get('etag')!;
    const res = await call('/mfe-manifest.json', { headers: { 'if-none-match': etag } });
    expect(res.status).toBe(304);
  });

  it('a manifest update takes effect on the next request (no shell redeploy)', async () => {
    const next = structuredClone(live);
    next.remotes['timeline']!.version = '1.1.0-b';
    await env.MANIFESTS.put(LIVE_MANIFEST_KEY, JSON.stringify(next));
    const body = (await (await call('/mfe-manifest.json')).json()) as DeploymentManifest;
    expect(body.remotes['timeline']!.version).toBe('1.1.0-b');
  });

  it('503s when nothing has been promoted yet', async () => {
    await env.MANIFESTS.delete(LIVE_MANIFEST_KEY);
    expect((await call('/mfe-manifest.json')).status).toBe(503);
  });
});

describe('versioned artifacts from R2', () => {
  it('serves remote entries with immutable caching and a JS content type', async () => {
    const res = await call('/remotes/timeline/1.0.0-a/remoteEntry.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(await res.text()).toBe('export const a = 1;');
  });

  it('serves the content bundle and ui artifact', async () => {
    expect((await call('/content/content.c1.json')).headers.get('content-type')).toBe('application/json');
    expect((await call('/ui/u2/ui.js')).status).toBe(200);
  });

  it('404s unknown artifacts and refuses traversal', async () => {
    expect((await call('/remotes/timeline/9.9.9/remoteEntry.js')).status).toBe(404);
    // The URL parser resolves %2e%2e segments before the Worker sees them: a harmless 404.
    expect((await call('/remotes/timeline/1.0.0-a/%2e%2e/%2e%2e/secret')).status).toBe(404);
    // Dot segments hidden behind encoded slashes reach the Worker and are refused.
    expect((await call('/remotes/timeline/1.0.0-a/..%2F..%2Fsecret')).status).toBe(400);
    expect((await call('/content/a/b')).status).toBe(404);
  });
});

describe('reserved /api', () => {
  it('returns 404 until the agent change lands', async () => {
    const res = await call('/api/chat');
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('signed preview override (?mfe-override)', () => {
  const qs = async (overrides: { name: string; version: string }[], secret = 'test-secret') =>
    new URLSearchParams(await signPreview(overrides, secret)).toString();

  it('a valid token loads the requested published version', async () => {
    const res = await call(`/mfe-manifest.json?${await qs([{ name: 'timeline', version: '1.1.0-b' }])}`);
    expect(res.headers.get('x-bf-preview')).toBe('applied');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const body = (await res.json()) as DeploymentManifest;
    expect(body.remotes['timeline']).toMatchObject({
      version: '1.1.0-b',
      entry: '/remotes/timeline/1.1.0-b/remoteEntry.js',
      scope: 'bf_timeline',
    });
    expect(body.remotes['skills']!.version).toBe('1.0.0-a');
  });

  it('can preview a ui version', async () => {
    const body = (await (
      await call(`/mfe-manifest.json?${await qs([{ name: 'ui', version: 'u2' }])}`)
    ).json()) as DeploymentManifest;
    expect(body.ui).toEqual({ version: 'u2', entry: '/ui/u2/ui.js' });
  });

  it('a missing token is ignored: the live manifest is served', async () => {
    const res = await call('/mfe-manifest.json?mfe-override=timeline@1.1.0-b');
    expect(res.headers.get('x-bf-preview')).toMatch(/^rejected/);
    expect(((await res.json()) as DeploymentManifest).remotes['timeline']!.version).toBe('1.0.0-a');
  });

  it('a forged token is rejected', async () => {
    const res = await call(
      `/mfe-manifest.json?${await qs([{ name: 'timeline', version: '1.1.0-b' }], 'wrong-secret')}`,
    );
    expect(res.headers.get('x-bf-preview')).toBe('rejected: bad-signature');
    expect(((await res.json()) as DeploymentManifest).remotes['timeline']!.version).toBe('1.0.0-a');
  });

  it('a registered remote that is not live yet can be previewed, using its registry entry', async () => {
    const res = await call(`/mfe-manifest.json?${await qs([{ name: 'patents', version: '0.0.0-p1' }])}`);
    expect(res.headers.get('x-bf-preview')).toBe('applied');
    const body = (await res.json()) as DeploymentManifest;
    expect(body.remotes['patents']).toEqual({
      version: '0.0.0-p1',
      entry: '/remotes/patents/0.0.0-p1/remoteEntry.js',
      type: 'module',
      scope: 'bf_patents',
      framework: 'svelte',
    });
    expect(body.remotes['timeline']!.version).toBe('1.0.0-a');
  });

  it('a remote that is neither live nor registered is rejected', async () => {
    await env.ARTIFACTS.put('remotes/mystery/1.0.0/remoteEntry.js', 'export {};');
    const res = await call(`/mfe-manifest.json?${await qs([{ name: 'mystery', version: '1.0.0' }])}`);
    expect(res.headers.get('x-bf-preview')).toBe('rejected: unknown remote mystery');
  });

  it('an unknown (unpublished) version is rejected even with a valid token', async () => {
    const res = await call(`/mfe-manifest.json?${await qs([{ name: 'timeline', version: '6.6.6' }])}`);
    expect(res.headers.get('x-bf-preview')).toBe('rejected: unknown version timeline@6.6.6');
    expect(((await res.json()) as DeploymentManifest).remotes['timeline']!.version).toBe('1.0.0-a');
  });

  it('a signed page request sets a preview cookie that the manifest request honors', async () => {
    const page = await call(`/skills?${await qs([{ name: 'timeline', version: '1.1.0-b' }])}`);
    const cookie = page.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^bf-preview=.+; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Strict$/);
    const manifest = await call('/mfe-manifest.json', { headers: { cookie: cookie.split(';')[0]! } });
    expect(((await manifest.json()) as DeploymentManifest).remotes['timeline']!.version).toBe('1.1.0-b');
  });

  it('an unsigned page request sets no cookie', async () => {
    expect((await call('/skills?mfe-override=timeline@1.1.0-b')).headers.get('set-cookie')).toBeNull();
  });
});

describe('canonical host: noindex elsewhere (discoverability)', () => {
  const STAGING = 'https://befreeman-edge-staging.example.workers.dev';
  const at = (origin: string, path: string) => worker.fetch(new Request(`${origin}${path}`), testEnv());

  it.each([
    ['HTML page', '/'],
    ['asset 404 page', '/nope'],
    ['manifest', '/mfe-manifest.json'],
    ['versioned artifact', '/remotes/timeline/1.0.0-a/remoteEntry.js'],
    ['missing artifact', '/remotes/timeline/9.9.9-z/remoteEntry.js'],
    ['reserved /api', '/api/anything'],
  ])('a staging host gets X-Robots-Tag: noindex on the %s', async (_label, path) => {
    const res = await at(STAGING, path);
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
  });

  it.each(['/', '/nope', '/mfe-manifest.json', '/remotes/timeline/1.0.0-a/remoteEntry.js'])(
    'befreeman.com never gets noindex (%s)',
    async (path) => {
      expect((await at(ORIGIN, path)).headers.get('x-robots-tag')).toBeNull();
    },
  );

  it('falls back to befreeman.com when CANONICAL_HOST is unset', async () => {
    const env2 = { ...testEnv(), CANONICAL_HOST: undefined };
    expect((await worker.fetch(new Request(`${ORIGIN}/`), env2)).headers.get('x-robots-tag')).toBeNull();
    expect((await worker.fetch(new Request(`${STAGING}/`), env2)).headers.get('x-robots-tag')).toBe(
      'noindex',
    );
  });
});

describe('canonical host: www and http redirects (site-hosting)', () => {
  const get = (url: string, method = 'GET') =>
    worker.fetch(new Request(url, { method, redirect: 'manual' }), testEnv());

  it('www → apex with path and query preserved (301)', async () => {
    const res = await get('https://www.befreeman.com/achievements/first-contentful-paint?tech=vue&x=1');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(
      'https://befreeman.com/achievements/first-contentful-paint?tech=vue&x=1',
    );
  });

  it('http on the canonical host → https (301)', async () => {
    const res = await get('http://befreeman.com/skills?a=b');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://befreeman.com/skills?a=b');
  });

  it('http://www goes straight to the https apex in one hop', async () => {
    const res = await get('http://www.befreeman.com/');
    expect(res.headers.get('location')).toBe('https://befreeman.com/');
  });

  it('redirects any method, before method checks', async () => {
    expect((await get('https://www.befreeman.com/', 'POST')).status).toBe(301);
  });

  it('redirect responses carry the security headers, and www is noindex', async () => {
    const res = await get('https://www.befreeman.com/');
    expect(res.headers.get('strict-transport-security')).toContain('max-age=');
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('https apex and other hosts are not redirected', async () => {
    expect((await get('https://befreeman.com/')).status).toBe(200);
    expect((await get('https://befreeman-edge-staging.example.workers.dev/')).status).toBe(200);
    expect((await get('http://localhost:8787/')).status).toBe(200);
  });
});

describe('remote-rendered slots', () => {
  beforeEach(async () => {
    await env.ARTIFACTS.put('remotes/patents/1.0.0-p/remoteEntry.js', 'export {};');
    await env.ARTIFACTS.put('remotes/patents/1.1.0-q/remoteEntry.js', 'export {};');
    await env.ARTIFACTS.put(
      'fragments/patents/1.0.0-p/c1/page.html',
      fragmentFor('1.0.0-p', 'page', '<p>live page</p>'),
    );
    await env.ARTIFACTS.put(
      'fragments/patents/1.0.0-p/c1/summary.html',
      fragmentFor('1.0.0-p', 'summary', '<p>live summary</p>'),
    );
    await env.ARTIFACTS.put(
      'fragments/patents/1.1.0-q/c1/page.html',
      fragmentFor('1.1.0-q', 'page', '<p>candidate page</p>'),
    );
  });

  it('fills an empty slot with the live fragment and preloads its stylesheet', async () => {
    const res = await call('/patents');
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain(
      '<div class="bf-slot" data-slot="patents" data-view="page"><div class="bf-remote-host" data-remote="patents" data-version="1.0.0-p"',
    );
    expect(html).toContain('<p>live page</p>');
    expect(html).toContain(
      '<link rel="preload" href="/remotes/patents/1.0.0-p/styles.css" as="style"></head>',
    );
    expect(res.headers.get('x-bf-fragment-missing')).toBeNull();
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
  });

  it('fills the slots it has fragments for and leaves the others empty', async () => {
    const html = await (await call('/home-with-preview')).text();
    expect(html).toContain(
      '<section id="timeline"><div class="bf-slot" data-slot="timeline" data-view="summary"></div></section>',
    );
    expect(html).toContain('<p>live summary</p>');
  });

  it('serves a signed preview with the candidate fragments, privately', async () => {
    const q = new URLSearchParams(
      await signPreview([{ name: 'patents', version: '1.1.0-q' }], 'test-secret'),
    ).toString();
    const res = await call(`/patents?${q}`);
    expect(await res.text()).toContain('<p>candidate page</p>');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await (await call('/patents')).text()).toContain('<p>live page</p>');
  });

  it('serves pages without remote-rendered slots byte-for-byte unchanged', async () => {
    const res = await call('/');
    expect(await res.text()).toBe('<!doctype html><title>page</title>');
    expect(res.headers.get('etag')).toBeNull();
  });

  it('serves the page with an empty slot and reports a missing fragment', async () => {
    await env.ARTIFACTS.delete('fragments/patents/1.0.0-p/c1/page.html');
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((m: unknown) => void errors.push(m));
    // Use a content version whose fragments were never rendered (and so are not cached either).
    const next = structuredClone(live);
    next.content = { version: 'c9', url: '/content/content.c9.json' };
    await env.MANIFESTS.put(LIVE_MANIFEST_KEY, JSON.stringify(next));
    const res = await call('/patents');
    spy.mockRestore();
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<div class="bf-slot" data-slot="patents" data-view="page"></div>');
    expect(res.headers.get('x-bf-fragment-missing')).toBe('patents/page');
    expect(JSON.parse(String(errors[0]))).toMatchObject({
      event: 'fragment-missing',
      remote: 'patents',
      version: '1.0.0-p',
      content: 'c9',
      view: 'page',
    });
  });

  it('fills a sub-page with its own fragment', async () => {
    await env.ARTIFACTS.put(
      'fragments/patents/1.0.0-p/c1/page/us-123.html',
      fragmentFor('1.0.0-p', 'page', '<p>detail of us-123</p>'),
    );
    const html = await (await call('/patents/us-123')).text();
    expect(html).toContain('<p>detail of us-123</p>');
    expect(html).not.toContain('<p>live page</p>');
  });

  it('reports which sub-page is missing, without falling back to the remote’s own page', async () => {
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((m: unknown) => void errors.push(m));
    const next = structuredClone(live);
    next.content = { version: 'c8', url: '/content/content.c8.json' };
    await env.MANIFESTS.put(LIVE_MANIFEST_KEY, JSON.stringify(next));
    await env.ARTIFACTS.put(
      'fragments/patents/1.0.0-p/c8/page.html',
      fragmentFor('1.0.0-p', 'page', '<p>live page</p>'),
    );
    const res = await call('/patents/us-123');
    spy.mockRestore();
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('data-view="page"></div>');
    expect(res.headers.get('x-bf-fragment-missing')).toBe('patents/page/us-123');
    expect(JSON.parse(String(errors[0]))).toMatchObject({
      event: 'fragment-missing',
      remote: 'patents',
      view: 'page',
      subPath: 'us-123',
    });
  });

  it('revalidates with an ETag that changes when the manifest changes', async () => {
    const first = await call('/patents');
    const etag = first.headers.get('etag');
    expect(first.headers.get('cache-control')).toBe('no-cache');
    expect(etag).toMatch(/^"[0-9a-f]{24}"$/);
    expect((await call('/patents', { headers: { 'if-none-match': etag! } })).status).toBe(304);

    await env.ARTIFACTS.put(
      'fragments/patents/1.1.0-q/c1/page.html',
      fragmentFor('1.1.0-q', 'page', '<p>candidate page</p>'),
    );
    const next = structuredClone(live);
    next.remotes['patents'] = {
      ...live.remotes['patents']!,
      version: '1.1.0-q',
      entry: '/remotes/patents/1.1.0-q/remoteEntry.js',
    };
    await env.MANIFESTS.put(LIVE_MANIFEST_KEY, JSON.stringify(next));
    const after = await call('/patents', { headers: { 'if-none-match': etag! } });
    expect(after.status).toBe(200);
    expect(after.headers.get('etag')).not.toBe(etag);
  });
});

describe('/fragments artifacts', () => {
  it('serves a fragment as an immutable HTML artifact', async () => {
    await env.ARTIFACTS.put('fragments/patents/1.0.0-p/c1/page.html', '<div>f</div>');
    const res = await call('/fragments/patents/1.0.0-p/c1/page.html');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(await res.text()).toBe('<div>f</div>');
  });

  it('serves a sub-page fragment', async () => {
    await env.ARTIFACTS.put('fragments/patents/1.0.0-p/c1/page/us-123.html', '<div>detail</div>');
    expect(await (await call('/fragments/patents/1.0.0-p/c1/page/us-123.html')).text()).toBe(
      '<div>detail</div>',
    );
  });

  it('404s a missing fragment without caching, and refuses other paths', async () => {
    const miss = await call('/fragments/patents/9.9.9-none/c1/summary.html');
    expect(miss.status).toBe(404);
    expect(miss.headers.get('cache-control')).toBe('no-store');
    expect((await call('/fragments/patents/1.0.0-p/c1/other.html')).status).toBe(404);
    for (const path of [
      'page/Upper.html',
      'page/a/b.html',
      'page/.html',
      'summary/us-123.html',
      'page/a--b.html',
    ]) {
      await env.ARTIFACTS.put(`fragments/patents/1.0.0-p/c1/${path}`, 'x');
      expect((await call(`/fragments/patents/1.0.0-p/c1/${path}`)).status).toBe(404);
    }
    expect([400, 404]).toContain((await call('/fragments/patents/%2e%2e/c1/page.html')).status);
  });
});
