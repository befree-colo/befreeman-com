import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureFragments } from './fragments';
import { LIVE, init, promote, promoteContent, publish, publishContent, readLive, rollback } from './release';
import type { SmokeCheck } from './release';
import { miniflareStores } from './stores';
import type { Stores } from './stores';

let stores: Stores;
let tmp: string;
const pass: SmokeCheck = async () => [];
const t = (n: number) => new Date(Date.UTC(2026, 10, 29, 12, 0, n));
const decoder = new TextDecoder();

/** A fake server-render entry: echoes the view, content version, and route, or throws on `boom`. */
const RENDER_MJS = `
export default {
  views: { summary: { js: 'never' }, page: { js: 'visible' } },
  styles: ['styles.css'],
  render(view, { content, route }) {
    if (content.boom) throw new Error('boom');
    return '<p>' + view + ':' + content.version + ':' + route.path + '</p>';
  },
};
`;

async function build(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmp, 'build-'));
  for (const [path, body] of Object.entries({ 'remoteEntry.js': '/* entry */', ...files })) {
    await mkdir(join(dir, path, '..'), { recursive: true });
    await writeFile(join(dir, path), body);
  }
  return dir;
}
const ssrBuild = () => build({ 'ssr/render.mjs': RENDER_MJS, 'styles.css': 'p{}' });

async function content(version: string, extra: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmp, 'content-'));
  await writeFile(join(dir, 'content.latest.json'), JSON.stringify({ version, file: `content.${version}.json` }));
  await writeFile(join(dir, `content.${version}.json`), JSON.stringify({ version, ...extra }));
  return publishContent(stores, dir);
}

async function fragment(key: string): Promise<string | null> {
  const bytes = await stores.artifacts.get(key);
  return bytes ? decoder.decode(bytes) : null;
}

async function bootstrap() {
  await publish(stores, 'ui', '1.0.0-a', await build({ 'ui.js': '' }));
  await publish(stores, 'timeline', '1.0.0-a', await build({}));
  const c1 = await content('c1');
  await init(stores, { ui: '1.0.0-a', content: c1, remotes: { timeline: '1.0.0-a' } }, t(0));
  await publish(stores, 'patents', '1.0.0-a', await ssrBuild());
  await promote(stores, 'patents', '1.0.0-a', pass, t(1));
}

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'bf-fragments-'));
  stores = await miniflareStores(
    new Miniflare({ modules: true, script: 'export default { fetch: () => new Response("") }', r2Buckets: ['ARTIFACTS'], kvNamespaces: ['MANIFESTS'] }),
  );
});
afterEach(async () => {
  await stores.close?.();
  await rm(tmp, { recursive: true, force: true });
});

describe('publish', () => {
  it('stores the server-render entry and renders every view against the live content', async () => {
    await bootstrap();
    expect(await stores.artifacts.exists('remotes/patents/1.0.0-a/ssr/render.mjs')).toBe(true);
    const page = await fragment('fragments/patents/1.0.0-a/c1/page.html');
    expect(page).toBe(
      '<div class="bf-remote-host" data-remote="patents" data-version="1.0.0-a" data-view="page" data-js="visible">' +
        '<template shadowrootmode="open"><link rel="stylesheet" href="/remotes/patents/1.0.0-a/styles.css">' +
        '<div class="bf-remote-root" data-ssr><p>page:c1:/patents</p></div></template></div>',
    );
    expect(await fragment('fragments/patents/1.0.0-a/c1/summary.html')).toContain('data-js="never"');
    expect(await fragment('fragments/patents/1.0.0-a/c1/summary.html')).toContain('<p>summary:c1:/</p>');
  });

  it('renders a candidate version before promotion, so previews have fragments', async () => {
    await bootstrap();
    await publish(stores, 'patents', '1.1.0-b', await ssrBuild());
    expect(await fragment('fragments/patents/1.1.0-b/c1/page.html')).toContain('data-version="1.1.0-b"');
    expect((await readLive(stores))?.remotes['patents']?.version).toBe('1.0.0-a');
  });

  it('leaves no published marker when rendering fails, so a retry can publish again', async () => {
    await publish(stores, 'ui', '1.0.0-a', await build({ 'ui.js': '' }));
    await init(stores, { ui: '1.0.0-a', content: await content('c1', { boom: true }), remotes: {} }, t(0));
    await expect(publish(stores, 'patents', '1.0.0-a', await ssrBuild())).rejects.toMatchObject({ code: 'render-failed' });
    expect(await stores.artifacts.exists('remotes/patents/1.0.0-a/.published')).toBe(false);
  });
});

describe('ensureFragments', () => {
  it('writes nothing when every fragment exists', async () => {
    await bootstrap();
    const put = vi.spyOn(stores.artifacts, 'put');
    const res = await ensureFragments(stores, (await readLive(stores))!);
    expect(res.rendered).toEqual([]);
    expect(put).not.toHaveBeenCalled();
  });

  it('skips remotes without a server-render entry', async () => {
    await bootstrap();
    const res = await ensureFragments(stores, (await readLive(stores))!);
    expect(res.skipped).toEqual(['timeline']);
    expect(await stores.artifacts.exists('fragments/timeline/1.0.0-a/c1/page.html')).toBe(false);
  });

  it('renders a fragment that went missing', async () => {
    await bootstrap();
    const live = (await readLive(stores))!;
    // A content version with no fragments yet stands in for deleted ones.
    const c9 = await content('c9');
    const res = await ensureFragments(stores, { ...live, content: c9 });
    expect(res.rendered.sort()).toEqual(['fragments/patents/1.0.0-a/c9/page.html', 'fragments/patents/1.0.0-a/c9/summary.html']);
  });

  it('names the remote, version, content version, and view when rendering fails', async () => {
    await bootstrap();
    const bad = await content('c2', { boom: true });
    const live = (await readLive(stores))!;
    await expect(ensureFragments(stores, { ...live, content: bad })).rejects.toThrow(/view of patents@1\.0\.0-a for content c2: boom/);
  });
});

describe('manifest swaps', () => {
  it('a content release re-renders every live remote before the manifest changes', async () => {
    await bootstrap();
    const c2 = await content('c2');
    await promoteContent(stores, c2, t(2));
    expect(await fragment('fragments/patents/1.0.0-a/c2/page.html')).toContain('<p>page:c2:/patents</p>');
    expect(await fragment('fragments/patents/1.0.0-a/c2/summary.html')).toContain('<p>summary:c2:/</p>');
  });

  it('a content release whose fragments cannot be rendered leaves the live manifest unchanged', async () => {
    await bootstrap();
    const before = await stores.manifests.get(LIVE);
    const bad = await content('c2', { boom: true });
    await expect(promoteContent(stores, bad, t(2))).rejects.toMatchObject({ code: 'render-failed' });
    expect(await stores.manifests.get(LIVE)).toBe(before);
  });

  it('promote renders fragments for the next manifest before its smoke check', async () => {
    await bootstrap();
    await publish(stores, 'patents', '1.1.0-b', await ssrBuild());
    await promoteContent(stores, await content('c2'), t(2));
    const seen: boolean[] = [];
    const smoke: SmokeCheck = async () => {
      seen.push(await stores.artifacts.exists('fragments/patents/1.1.0-b/c2/page.html'));
      return [];
    };
    await promote(stores, 'patents', '1.1.0-b', smoke, t(3));
    expect(seen).toEqual([true]);
  });

  it('rolling back after a content release renders the older version against the live content', async () => {
    await bootstrap();
    await publish(stores, 'patents', '1.1.0-b', await ssrBuild());
    await promote(stores, 'patents', '1.1.0-b', pass, t(2));
    await promoteContent(stores, await content('c2'), t(3));
    expect(await stores.artifacts.exists('fragments/patents/1.0.0-a/c2/page.html')).toBe(false);
    await rollback(stores, 'patents', '1.0.0-a', t(4));
    expect(await fragment('fragments/patents/1.0.0-a/c2/page.html')).toContain('<p>page:c2:/patents</p>');
    expect((await readLive(stores))?.remotes['patents']?.version).toBe('1.0.0-a');
  });
});
