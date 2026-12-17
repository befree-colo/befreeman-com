import { afterEach, describe, expect, it } from 'vitest';
import type { CareerContentBundle } from '@befreeman/content';
import { countingBus, settle } from '@befreeman/mfe-contract/testing';
import { mount } from './mount';
import { content } from '../test/harness';

afterEach(() => document.body.replaceChildren());

/** A host whose shadow root already holds server markup, as the shell prepares it before mounting. */
function serverRenderedHost() {
  const host = document.createElement('div');
  document.body.append(host);
  // jsdom does not parse declarative shadow roots; build the equivalent by hand.
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML =
    '<link rel="stylesheet" href="/remotes/achievements/x/styles.css"><div class="bf-remote-root" data-ssr><p>server</p></div>';
  const el = document.createElement('div');
  el.className = 'bf-remote-root';
  el.hidden = true;
  shadow.append(el);
  return { shadow, el };
}

const ctx = (b: CareerContentBundle, subPath = '') => ({
  route: {
    path: subPath ? `/achievements/${subPath}` : '/achievements',
    subPath,
    query: new URLSearchParams(),
  },
  view: 'page' as const,
  content: b,
  bus: countingBus(),
  theme: 'light' as const,
  meta: { name: 'achievements', version: 'x', framework: 'angular' },
});

describe('mounting over server-rendered markup', () => {
  it('renders beside the SSR root without touching it, and adopts its styles', async () => {
    const { shadow, el } = serverRenderedHost();
    const b = await content();
    const instance = await mount(el, ctx(b));
    await settle();

    expect(el.querySelectorAll('li[data-entity-id]')).toHaveLength(b.achievements.length);
    expect(shadow.querySelector('[data-ssr]')?.textContent).toBe('server');
    expect(shadow.querySelector('link[rel="stylesheet"]')).not.toBeNull();
    expect(shadow.adoptedStyleSheets.length).toBeGreaterThan(0);

    await instance.unmount();
    expect(el.childNodes).toHaveLength(0);
    expect(shadow.querySelector('[data-ssr]')).not.toBeNull();
  });

  it('does not replay the metric cards’ entrance animation over server markup', async () => {
    const b = await content();
    const a = b.achievements.find((x) => x.metrics?.length)!;
    const { el } = serverRenderedHost();
    await mount(el, ctx(b, a.id));
    await settle();
    const cards = [...el.querySelectorAll('[data-testid="metrics"] > div')];
    expect(cards).toHaveLength(a.metrics!.length);
    for (const card of cards) {
      expect(card.className).not.toContain('animate-rise');
      expect(card.className).toContain('bg-surface-raised');
    }
  });

  it('animates the metric cards in on a plain client mount', async () => {
    const b = await content();
    const a = b.achievements.find((x) => x.metrics?.length)!;
    const host = document.createElement('div');
    document.body.append(host);
    const el = document.createElement('div');
    host.attachShadow({ mode: 'open' }).append(el);
    await mount(el, ctx(b, a.id));
    await settle();
    expect(el.querySelector('[data-testid="metrics"] > div')?.className).toContain(
      'motion-safe:animate-rise',
    );
  });
});
