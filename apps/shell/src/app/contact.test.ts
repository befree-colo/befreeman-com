import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CareerContentBundle } from '@befreeman/content';
import { initContact } from './contact';
import { createContentLoader } from './content-loader';

const show = vi.fn();
customElements.define(
  'bf-dialog',
  class extends HTMLElement {
    show = show;
  },
);

const withToken = (contactToken: string | null) =>
  ({ profile: { contactToken } }) as unknown as CareerContentBundle;
const button = () => document.getElementById('contact-email')!;
const open = () => document.querySelector<HTMLElement>('[data-contact-trigger]')!.click();

/** A fresh document per test, since the dialog listens on the whole document. */
let doc: HTMLElement;
beforeEach(() => {
  show.mockClear();
  document.body.innerHTML =
    '<div><button data-contact-trigger>Email me</button></div><bf-dialog id="contact-dialog"><div data-contact-links><a href="https://x.test">X</a></div><button id="contact-email" hidden>Email</button></bf-dialog>';
  doc = document.body;
});

describe('contact dialog', () => {
  it('loads the content only when it opens, then offers the email button', async () => {
    const fetchBundle = vi.fn(async () => withToken('token'));
    initContact(document, createContentLoader(fetchBundle));
    expect(fetchBundle).not.toHaveBeenCalled();
    open();
    await vi.waitFor(() => expect(button().hidden).toBe(false));
    expect(show).toHaveBeenCalled();
    expect(fetchBundle).toHaveBeenCalledOnce();
    expect(doc.innerHTML).not.toContain('token');
    expect(doc.querySelector('[data-contact-links] a')).not.toBeNull();
  });

  it('still opens when the content is unavailable, and tries again next time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetchBundle = vi
      .fn<() => Promise<CareerContentBundle>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(withToken('token'));
    initContact(document, createContentLoader(fetchBundle));
    open();
    await vi.waitFor(() => expect(show).toHaveBeenCalled());
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(button().hidden).toBe(true);
    open();
    await vi.waitFor(() => expect(button().hidden).toBe(false));
  });

  it('offers no email button when the profile has no address', async () => {
    const fetchBundle = vi.fn(async () => withToken(null));
    initContact(document, createContentLoader(fetchBundle));
    open();
    await vi.waitFor(() => expect(fetchBundle).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 5));
    expect(button().hidden).toBe(true);
  });
});
