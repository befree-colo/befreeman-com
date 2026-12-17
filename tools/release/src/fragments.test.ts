import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseManifest } from '@befreeman/mfe-contract/manifest';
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
/** The same with a sub-page per achievement in the content; `boomId` makes one of them fail. */
const SUB_PAGES_MJS = `
export default {
  views: { summary: { js: 'never' }, page: { js: 'visible' } },
  styles: ['styles.css'],
  subPaths: (content) => content.ids,
  render(view, { content, route }) {
    if (route.subPath && route.subPath === content.boomId) throw new Error('boom');
    return '<p>' + view + ':' + content.version + ':' + route.path + ':' + route.subPath + '</p>';
  },
};
`;
const subPagesBuild = () => build({ 'ssr/render.mjs': SUB_PAGES_MJS, 'styles.css': 'p{}' });
const ssrBuild = () => build({ 'ssr/render.mjs': RENDER_MJS, 'styles.css': 'p{}' });

async function content(version: string, extra: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmp, 'content-'));
  await writeFile(
    join(dir, 'content.latest.json'),
    JSON.stringify({ version, file: `content.${version}.json` }),
  );
  await writeFile(join(dir, `content.${version}.json`), JSON.stringify({ version, ...extra }));
  return publishContent(stores, dir);
}

async function fragment(key: string): Promise<string | null> {
  const bytes = await stores.artifacts.get(key);
  return bytes ? decoder.decode(bytes) : null;
}

async function bootstrap() {
  await publish(stores, 'ui', '1.0.0-a', await build({ 'ui.js': '' }));
  await publish(stores, 'timeline', '1.0.0-a', await ssrBuild());
  const c1 = await content('c1');
  await init(stores, { ui: '1.0.0-a', content: c1, remotes: { timeline: '1.0.0-a' } }, t(0));
  await publish(stores, 'patents', '1.0.0-a', await ssrBuild());
  await promote(stores, 'patents', '1.0.0-a', pass, t(1));
}

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'bf-fragments-'));
  stores = await miniflareStores(
    new Miniflare({
      modules: true,
      script: 'export default { fetch: () => new Response("") }',
      r2Buckets: ['ARTIFACTS'],
      kvNamespaces: ['MANIFESTS'],
    }),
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
    await expect(publish(stores, 'patents', '1.0.0-a', await ssrBuild())).rejects.toMatchObject({
      code: 'render-failed',
    });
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

  it('renders every live remote', async () => {
    await bootstrap();
    expect(await stores.artifacts.exists('fragments/timeline/1.0.0-a/c1/page.html')).toBe(true);
    expect(await stores.artifacts.exists('fragments/patents/1.0.0-a/c1/page.html')).toBe(true);
  });

  it('renders a fragment that went missing', async () => {
    await bootstrap();
    const live = (await readLive(stores))!;
    // A content version with no fragments yet stands in for deleted ones.
    const c9 = await content('c9');
    const res = await ensureFragments(stores, { ...live, content: c9 });
    expect(res.rendered.sort()).toEqual([
      'fragments/patents/1.0.0-a/c9/page.html',
      'fragments/patents/1.0.0-a/c9/summary.html',
      'fragments/timeline/1.0.0-a/c9/page.html',
      'fragments/timeline/1.0.0-a/c9/summary.html',
    ]);
  });

  it('names the remote, version, content version, and view when rendering fails', async () => {
    await bootstrap();
    const bad = await content('c2', { boom: true });
    const live = (await readLive(stores))!;
    await expect(ensureFragments(stores, { ...live, content: bad }, { only: ['patents'] })).rejects.toThrow(
      /view of patents@1\.0\.0-a for content c2: boom/,
    );
  });
});

describe('sub-pages', () => {
  const prefix = 'fragments/achievements/1.0.0-a';
  async function bootstrapAchievements() {
    await publish(stores, 'ui', '1.0.0-a', await build({ 'ui.js': '' }));
    const c1 = await content('c1', { ids: ['cloud-move', 'api'] });
    await init(stores, { ui: '1.0.0-a', content: c1, remotes: {} }, t(0));
    await publish(stores, 'achievements', '1.0.0-a', await subPagesBuild());
    await promote(stores, 'achievements', '1.0.0-a', pass, t(1));
  }

  it('each get a page fragment, beside the remote’s own page', async () => {
    await bootstrapAchievements();
    expect(await fragment(`${prefix}/c1/page/cloud-move.html`)).toContain(
      '<p>page:c1:/achievements/cloud-move:cloud-move</p>',
    );
    expect(await fragment(`${prefix}/c1/page/cloud-move.html`)).toContain(
      'data-view="page" data-js="visible"',
    );
    expect(await fragment(`${prefix}/c1/page/api.html`)).toContain('<p>page:c1:/achievements/api:api</p>');
    expect(await fragment(`${prefix}/c1/page.html`)).toContain('<p>page:c1:/achievements:</p>');
    expect(await fragment(`${prefix}/c1/summary.html`)).toContain('<p>summary:c1:/:</p>');
    expect(await stores.artifacts.exists(`${prefix}/c1/summary/api.html`)).toBe(false);
  });

  it('follow the content that is released', async () => {
    await bootstrapAchievements();
    await promoteContent(stores, await content('c2', { ids: ['api', 'new-one'] }), t(2));
    expect(await fragment(`${prefix}/c2/page/new-one.html`)).toContain(':c2:');
    expect(await stores.artifacts.exists(`${prefix}/c2/page/cloud-move.html`)).toBe(false);
  });

  it('that fail to render are named, and leave the live manifest unchanged', async () => {
    await bootstrapAchievements();
    const before = await stores.manifests.get(LIVE);
    const bad = await content('c2', { ids: ['api'], boomId: 'api' });
    await expect(promoteContent(stores, bad, t(2))).rejects.toThrow(
      /page view of "api" of achievements@1\.0\.0-a for content c2: boom/,
    );
    expect(await stores.manifests.get(LIVE)).toBe(before);
  });

  it('with an invalid sub-path fail the release', async () => {
    await bootstrapAchievements();
    const bad = await content('c2', { ids: ['../escape'] });
    await expect(promoteContent(stores, bad, t(2))).rejects.toThrow(/invalid sub-page "\.\.\/escape"/);
  });
});

describe('storage calls', () => {
  it('are not repeated for fragments this run has already seen', async () => {
    await bootstrap();
    const live = (await readLive(stores))!;
    await ensureFragments(stores, live);
    const exists = vi.spyOn(stores.artifacts, 'exists');
    const get = vi.spyOn(stores.artifacts, 'get');
    const res = await ensureFragments(stores, live);
    expect(exists).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(res).toEqual({ rendered: [] });
  });

  /** In-memory storage that records how many calls overlap. */
  function countingStores(concurrency: number | undefined, files: Map<string, Uint8Array>, failOn?: string) {
    const stats = { running: 0, peak: 0 };
    const call = async <T>(fn: () => T): Promise<T> => {
      stats.peak = Math.max(stats.peak, ++stats.running);
      await new Promise((r) => setTimeout(r, 2));
      stats.running--;
      return fn();
    };
    const artifacts = {
      ...(concurrency ? { concurrency } : {}),
      exists: (key: string) => call(() => files.has(key)),
      get: (key: string) => call(() => files.get(key) ?? null),
      put: (key: string, body: Uint8Array) =>
        call(() => {
          if (key === failOn) throw new Error('storage is down');
          files.set(key, body);
        }),
    };
    return { stats, files, stores: { artifacts, manifests: stores.manifests } satisfies Stores };
  }
  const ids = Array.from({ length: 20 }, (_, i) => `entry-${i}`);
  const manifest = parseManifest({
    v: 1,
    content: { version: 'c1', url: '/content/content.c1.json' },
    ui: { version: '1', entry: '/ui/1/ui.js' },
    remotes: {
      achievements: {
        version: '1',
        entry: '/remotes/achievements/1/remoteEntry.js',
        type: 'module',
        scope: 'bf_achievements',
        framework: 'angular',
      },
    },
  });
  const seeded = () =>
    new Map([
      ['remotes/achievements/1/ssr/render.mjs', new TextEncoder().encode(SUB_PAGES_MJS)],
      ['content/content.c1.json', new TextEncoder().encode(JSON.stringify({ version: 'c1', ids }))],
    ]);

  it.each([
    [8, 8],
    [undefined, 1],
  ])('with a limit of %s, at most %s overlap', async (limit, peak) => {
    const s = countingStores(limit, seeded());
    expect((await ensureFragments(s.stores, manifest)).rendered).toHaveLength(22);
    expect(s.stats.peak).toBe(peak);
  });

  it('fail the release when one write fails, and are tried again next time', async () => {
    const files = seeded();
    const failing = 'fragments/achievements/1/c1/page/entry-3.html';
    const s = countingStores(8, files, failing);
    await expect(ensureFragments(s.stores, manifest)).rejects.toThrow(
      /could not store the page view of "entry-3" .*storage is down/,
    );
    expect(files.has(failing)).toBe(false);
    const retry = countingStores(8, files);
    expect((await ensureFragments(retry.stores, manifest)).rendered).toContain(failing);
  });
});

describe('a remote version without a server-render entry', () => {
  it('fails publish, naming the remote and version, and leaves the live manifest unchanged', async () => {
    await bootstrap();
    const before = await stores.manifests.get(LIVE);
    await expect(publish(stores, 'timeline', '1.1.0-b', await build({}))).rejects.toMatchObject({
      code: 'render-failed',
      message: expect.stringMatching(/timeline@1\.1\.0-b has no server-render entry/),
    });
    expect(await stores.artifacts.exists('remotes/timeline/1.1.0-b/.published')).toBe(false);
    expect(await stores.manifests.get(LIVE)).toBe(before);
  });

  it('fails a rollback to a version published before every remote had one', async () => {
    await bootstrap();
    // A version from before the rule: published, but with no ssr/render.mjs.
    await stores.artifacts.put(
      'remotes/timeline/0.9.0-old/remoteEntry.js',
      new TextEncoder().encode('/* old */'),
      'text/javascript',
    );
    await stores.artifacts.put(
      'remotes/timeline/0.9.0-old/.published',
      new TextEncoder().encode(''),
      'text/plain',
    );
    const before = await stores.manifests.get(LIVE);
    await expect(rollback(stores, 'timeline', '0.9.0-old', t(2))).rejects.toThrow(
      /timeline@0\.9\.0-old has no server-render entry/,
    );
    expect(await stores.manifests.get(LIVE)).toBe(before);
  });
});

describe('a summary that asks for JavaScript', () => {
  it('fails the release, naming the remote and the view', async () => {
    await bootstrap();
    const before = await stores.manifests.get(LIVE);
    const greedy = await build({
      'ssr/render.mjs': RENDER_MJS.replace("js: 'never'", "js: 'visible'"),
      'styles.css': '',
    });
    await expect(publish(stores, 'patents', '1.1.0-b', greedy)).rejects.toThrow(
      /patents@1\.1\.0-b .*summary view declares js "visible"/,
    );
    expect(await stores.manifests.get(LIVE)).toBe(before);
  });
});

describe('views and JavaScript policies', () => {
  it('refuses a summary declared interaction', async () => {
    await bootstrap();
    const before = await stores.manifests.get(LIVE);
    const eager = await build({
      'ssr/render.mjs': RENDER_MJS.replace("js: 'never'", "js: 'interaction'"),
      'styles.css': '',
    });
    await expect(publish(stores, 'patents', '1.1.0-b', eager)).rejects.toThrow(
      /patents@1\.1\.0-b .*summary view declares js "interaction"/,
    );
    expect(await stores.manifests.get(LIVE)).toBe(before);
  });

  it('refuses interaction on a view other than panel, and unknown views or policies', async () => {
    await bootstrap();
    const page = await build({
      'ssr/render.mjs': RENDER_MJS.replace("js: 'visible'", "js: 'interaction'"),
      'styles.css': '',
    });
    await expect(publish(stores, 'patents', '1.1.0-b', page)).rejects.toThrow(
      /page view declares js "interaction", which only a panel view may/,
    );
    const odd = await build({
      'ssr/render.mjs': RENDER_MJS.replace("page: { js: 'visible' }", "sidebar: { js: 'load' }"),
      'styles.css': '',
    });
    await expect(publish(stores, 'patents', '1.1.0-c', odd)).rejects.toThrow(/unknown view "sidebar"/);
    const lazy = await build({
      'ssr/render.mjs': RENDER_MJS.replace("js: 'visible'", "js: 'idle'"),
      'styles.css': '',
    });
    await expect(publish(stores, 'patents', '1.1.0-d', lazy)).rejects.toThrow(/unknown js policy "idle"/);
    const styled = await build({
      'ssr/render.mjs': RENDER_MJS.replace("js: 'visible'", "js: 'visible', styles: 'styles.css'"),
      'styles.css': '',
    });
    await expect(publish(stores, 'patents', '1.1.0-e', styled)).rejects.toThrow(
      /page view declares styles that are not a list/,
    );
  });

  it('accepts an agent build with panel and page fragments', async () => {
    await bootstrap();
    const agent = await build({
      'ssr/render.mjs': RENDER_MJS.replace(
        "summary: { js: 'never' }, page: { js: 'visible' }",
        "panel: { js: 'interaction', styles: [] }, page: { js: 'visible' }",
      ),
      'styles.css': 'p{}',
    });
    await publish(stores, 'agent', '1.0.0-a', agent);
    await promote(stores, 'agent', '1.0.0-a', pass, t(2));
    const panel = await fragment('fragments/agent/1.0.0-a/c1/panel.html');
    expect(panel).toContain('data-view="panel" data-js="interaction"');
    expect(panel).toContain('<p>panel:c1:/ask</p>');
    // The panel declares its own (no) stylesheets; the page links the entry's.
    expect(panel).not.toContain('<link rel="stylesheet"');
    const page = await fragment('fragments/agent/1.0.0-a/c1/page.html');
    expect(page).toContain('<p>page:c1:/ask</p>');
    expect(page).toContain('<link rel="stylesheet" href="/remotes/agent/1.0.0-a/styles.css">');
    expect(await stores.artifacts.exists('fragments/agent/1.0.0-a/c1/summary.html')).toBe(false);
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
