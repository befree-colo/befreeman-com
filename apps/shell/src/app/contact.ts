import { decodeContact } from '@befreeman/content';
import type { ContentLoader } from './content-loader';

/**
 * Contact dialog. Its profile links are pre-rendered. The email address exists only as an obfuscated token in
 * the content bundle, which loads when the dialog first opens; it is decoded at click time and never written
 * into the DOM.
 */
export function initContact(doc: Document, content: ContentLoader): void {
  const dialog = doc.getElementById('contact-dialog') as
    (HTMLElement & { show(): void; close(): void }) | null;
  if (!dialog) return;

  let wired = false;
  const showEmail = async () => {
    const emailButton = doc.getElementById('contact-email');
    if (wired || !emailButton) return;
    const token = (await content.load()).profile.contactToken;
    if (wired || !token) return;
    wired = true;
    emailButton.hidden = false;
    emailButton.addEventListener('click', () => {
      window.location.href = `mailto:${decodeContact(token)}`;
    });
  };

  doc.addEventListener('click', (e) => {
    const trigger = e
      .composedPath()
      .find((n): n is HTMLElement => n instanceof HTMLElement && n.hasAttribute('data-contact-trigger'));
    if (!trigger) return;
    e.preventDefault();
    // The shared components may still be loading: open as soon as the dialog is defined.
    void customElements.whenDefined('bf-dialog').then(() => dialog.show());
    showEmail().catch((error: unknown) => console.error('[shell] the email button is unavailable', error));
  });
}
