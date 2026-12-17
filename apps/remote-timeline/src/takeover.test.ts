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
    '<link rel="stylesheet" href="/remotes/timeline/x/styles.css"><div class="bf-remote-root" data-ssr><p>server</p></div>';
  const el = document.createElement('div');
  el.className = 'bf-remote-root';
  el.hidden = true;
  shadow.append(el);
  return { shadow, el };
}

const ctx = (b: CareerContentBundle) => ({
  route: { path: '/timeline', subPath: '', query: new URLSearchParams() },
  view: 'page' as const,
  content: b,
  bus: countingBus(),
  theme: 'light' as const,
  meta: { name: 'timeline', version: 'x', framework: 'vue' },
});

describe('mounting over server-rendered markup', () => {
  it('renders beside the SSR root without touching it, and adopts its styles', async () => {
    const { shadow, el } = serverRenderedHost();
    const b = await content();
    const instance = await mount(el, ctx(b));
    await settle();

    expect(el.querySelectorAll('[data-testid="timeline"] > li')).toHaveLength(b.roles.length);
    expect(shadow.querySelector('[data-ssr]')?.textContent).toBe('server');
    expect(shadow.querySelector('link[rel="stylesheet"]')).not.toBeNull();
    expect(shadow.adoptedStyleSheets.length).toBeGreaterThan(0);

    await instance.unmount();
    expect(el.childNodes).toHaveLength(0);
    expect(shadow.querySelector('[data-ssr]')).not.toBeNull();
  });

  it('does not replay the cards’ entrance animation over server markup', async () => {
    const { el } = serverRenderedHost();
    await mount(el, ctx(await content()));
    await settle();
    const cards = [...el.querySelectorAll('bf-card')];
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) expect(card.className).not.toContain('animate-rise');
  });

  it('animates the cards in on a plain client mount', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const el = document.createElement('div');
    host.attachShadow({ mode: 'open' }).append(el);
    await mount(el, ctx(await content()));
    await settle();
    expect(el.querySelector('bf-card')?.className).toContain('motion-safe:animate-rise');
  });
});
