import { afterEach, describe, expect, it } from 'vitest';
import type { CareerContentBundle } from '@befreeman/content';
import { countingBus, settle } from '@befreeman/mfe-contract/testing';
import { mount } from './mount';
import { content } from '../test/harness';

afterEach(() => document.body.replaceChildren());

/**
 * The shell mounts a remote-rendered remote into a fresh root inside the fragment's
 * existing shadow root, then swaps out the server markup itself. The remote must
 * render only into its own element and leave the server markup and link alone.
 */
describe('mounting over server-rendered markup', () => {
  it('renders beside the SSR root without touching it, and adopts its styles', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    // jsdom does not parse declarative shadow roots; build the equivalent by hand.
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      '<link rel="stylesheet" href="/remotes/patents/x/styles.css"><div class="bf-remote-root" data-ssr><p>server</p></div>';
    const el = document.createElement('div');
    el.className = 'bf-remote-root';
    el.hidden = true;
    shadow.append(el);

    const b: CareerContentBundle = await content();
    const instance = await mount(el, {
      route: { path: '/patents', subPath: '', query: new URLSearchParams() },
      view: 'page',
      content: b,
      bus: countingBus(),
      theme: 'light',
      meta: { name: 'patents', version: 'x', framework: 'svelte' },
    });
    await settle();

    expect(el.querySelectorAll('[data-entity-id]')).toHaveLength(b.patents.length);
    expect(shadow.querySelector('[data-ssr]')?.textContent).toBe('server');
    expect(shadow.querySelector('link[rel="stylesheet"]')).not.toBeNull();
    expect(shadow.adoptedStyleSheets.length).toBeGreaterThan(0);

    await instance.unmount();
    expect(el.childNodes).toHaveLength(0);
    expect(shadow.querySelector('[data-ssr]')).not.toBeNull();
  });
});
