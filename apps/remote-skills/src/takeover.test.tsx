import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { countingBus } from '@befreeman/mfe-contract/testing';
import { mount } from './mount';
import { content } from '../test/harness';

afterEach(() => document.body.replaceChildren());

describe('mounting over server-rendered markup', () => {
  it('renders beside the SSR root without touching it, and adopts its styles', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    // jsdom does not parse declarative shadow roots; build the equivalent by hand.
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      '<link rel="stylesheet" href="/remotes/skills/x/styles.css"><div class="bf-remote-root" data-ssr><p>server</p></div>';
    const el = document.createElement('div');
    el.className = 'bf-remote-root';
    el.hidden = true;
    shadow.append(el);

    const b = await content();
    let instance!: Awaited<ReturnType<typeof mount>>;
    await act(async () => {
      instance = await mount(el, {
        route: { path: '/skills', subPath: '', query: new URLSearchParams() },
        view: 'page',
        content: b,
        bus: countingBus(),
        theme: 'light',
        meta: { name: 'skills', version: 'x', framework: 'react' },
      });
    });

    expect(el.querySelectorAll('button[data-skill]')).toHaveLength(b.skills.length);
    expect(shadow.querySelector('[data-ssr]')?.textContent).toBe('server');
    expect(shadow.querySelector('link[rel="stylesheet"]')).not.toBeNull();
    expect(shadow.adoptedStyleSheets.length).toBeGreaterThan(0);

    await act(async () => void (await instance.unmount()));
    expect(el.childNodes).toHaveLength(0);
    expect(shadow.querySelector('[data-ssr]')).not.toBeNull();
  });
});
