import { describe, expect, it } from 'vitest';
import type { DeploymentManifest } from './manifest';
import { parseManifest } from './manifest';
import { fillSlotsText, fragmentEnvelope, fragmentKey, fragmentKeyFor, fragmentUrl, isRemoteRendered, parseSlotsMeta, remoteAssetUrl, stylesheetPreloads } from './render';

const live: DeploymentManifest = parseManifest({
  v: 1,
  content: { version: 'c1', url: '/content/content.c1.json' },
  ui: { version: '1.0.0', entry: '/ui/1.0.0/ui.js' },
  remotes: {
    patents: { version: '1.0.0-a', entry: '/remotes/patents/1.0.0-a/remoteEntry.js', type: 'module', scope: 'bf_patents', framework: 'svelte' },
  },
});

describe('fragment keys', () => {
  it('derive from the remote and content versions in the manifest', () => {
    expect(fragmentKey(live, 'patents', 'summary')).toBe('fragments/patents/1.0.0-a/c1/summary.html');
    expect(fragmentUrl(live, 'patents', 'page')).toBe('/fragments/patents/1.0.0-a/c1/page.html');
    expect(fragmentKeyFor('patents', '1.0.0-a', 'c1', 'page')).toBe(fragmentKey(live, 'patents', 'page'));
  });

  it('follow a preview-applied manifest', () => {
    const preview = structuredClone(live);
    preview.remotes['patents'] = { ...live.remotes['patents']!, version: '1.1.0-b', entry: '/remotes/patents/1.1.0-b/remoteEntry.js' };
    expect(fragmentKey(preview, 'patents', 'page')).toBe('fragments/patents/1.1.0-b/c1/page.html');
    expect(fragmentKey(live, 'patents', 'page')).toBe('fragments/patents/1.0.0-a/c1/page.html');
  });

  it('change with the content version', () => {
    const next = { ...live, content: { version: 'c2', url: '/content/content.c2.json' } };
    expect(fragmentKey(next, 'patents', 'summary')).toBe('fragments/patents/1.0.0-a/c2/summary.html');
  });

  it('are null for a remote the manifest does not reference', () => {
    expect(fragmentKey(live, 'timeline', 'page')).toBeNull();
    expect(fragmentUrl(live, 'timeline', 'page')).toBeNull();
  });
});

describe('fragmentEnvelope', () => {
  it('wraps the markup in a declarative shadow root with the remote identity and stylesheets', () => {
    const html = fragmentEnvelope({
      name: 'patents',
      version: '1.0.0-a',
      view: 'summary',
      js: 'never',
      styles: [remoteAssetUrl('patents', '1.0.0-a', 'styles.css')],
      html: '<p>hi</p>',
    });
    expect(html).toBe(
      '<div class="bf-remote-host" data-remote="patents" data-version="1.0.0-a" data-view="summary" data-js="never">' +
        '<template shadowrootmode="open"><link rel="stylesheet" href="/remotes/patents/1.0.0-a/styles.css">' +
        '<div class="bf-remote-root" data-ssr><p>hi</p></div></template></div>',
    );
  });

  it('escapes attribute values', () => {
    const html = fragmentEnvelope({ name: 'x"><script>', version: '1&2', view: 'page', js: 'load', styles: ['/a.css?x="y"'], html: '' });
    expect(html).toContain('data-remote="x&quot;&gt;&lt;script&gt;"');
    expect(html).toContain('data-version="1&amp;2"');
    expect(html).toContain('href="/a.css?x=&quot;y&quot;"');
    expect(html).not.toContain('<script>');
  });
});

describe('REMOTE_RENDERED', () => {
  it('covers patents, timeline and skills; achievements still ships a fallback', () => {
    for (const name of ['patents', 'timeline', 'skills']) expect(isRemoteRendered(name)).toBe(true);
    expect(isRemoteRendered('achievements')).toBe(false);
  });
});

describe('page slot helpers', () => {
  it('parse the bf-slots meta, ignoring malformed entries', () => {
    expect(parseSlotsMeta('<meta name="bf-slots" content="patents:summary, timeline:page,bad,x:nope,Up:page">')).toEqual([
      { name: 'patents', view: 'summary' },
      { name: 'timeline', view: 'page' },
    ]);
    expect(parseSlotsMeta('<title>no slots</title>')).toEqual([]);
  });

  it('preload each linked stylesheet once', () => {
    const f = '<link rel="stylesheet" href="/a.css"><link rel="stylesheet" href="/b.css">';
    expect(stylesheetPreloads([f, '<link rel="stylesheet" href="/a.css">'])).toBe(
      '<link rel="preload" href="/a.css" as="style"><link rel="preload" href="/b.css" as="style">',
    );
  });

  it('fill empty remote-rendered slots and leave everything else alone', () => {
    const page = '<head></head><div data-slot="patents" data-view="page"></div><div data-slot="timeline"><p>x</p></div>';
    const out = fillSlotsText(page, new Map([['patents/page', '<i>f</i>']]));
    expect(out).toBe('<head></head><div data-slot="patents" data-view="page"><i>f</i></div><div data-slot="timeline"><p>x</p></div>');
  });
});
