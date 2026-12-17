/** What a slot shows while its remote's view is on the way, or when it can't be loaded. */

const ANNOUNCE_AFTER_MS = 500;

/**
 * Placeholders for slots that wait for their view. The skeleton itself is CSS on `[data-placeholder]`, so a
 * slot stays empty until its view arrives. One page-level status speaks for every slot, once, and only if the
 * wait is noticeable.
 */
export class Placeholders {
  private readonly waiting = new Set<HTMLElement>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly doc: Document) {}

  show(slot: HTMLElement): void {
    slot.dataset['placeholder'] = '';
    slot.setAttribute('aria-busy', 'true');
    this.waiting.add(slot);
    this.timer ??= setTimeout(() => this.announce('Loading…'), ANNOUNCE_AFTER_MS);
  }

  hide(slot: HTMLElement): void {
    if (!this.waiting.delete(slot)) return;
    delete slot.dataset['placeholder'];
    slot.removeAttribute('aria-busy');
    if (!this.waiting.size) this.settle();
  }

  /** Forget every slot, e.g. when the page they were on is replaced. */
  clear(): void {
    for (const slot of [...this.waiting]) this.hide(slot);
    this.settle();
  }

  announce(text: string): void {
    const status = this.doc.querySelector('[data-page-status]');
    if (status) status.textContent = text;
  }

  private settle(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.doc.querySelector('[data-page-status]')?.textContent === 'Loading…') this.announce('');
  }
}

export interface SlotErrorOptions {
  /** The section's name, e.g. "Achievements". */
  label: string;
  /** The section's own page. */
  href: string;
  onRetry: () => void;
}

/** Show that a section couldn't be loaded, with a retry and a link to its page. Returns the retry button. */
export function showSlotError(
  slot: HTMLElement,
  { label, href, onRetry }: SlotErrorOptions,
): HTMLButtonElement {
  const doc = slot.ownerDocument;
  clearSlotError(slot);
  const box = doc.createElement('div');
  box.className = 'bf-slot-error';

  const text = doc.createElement('p');
  text.textContent = `${label} couldn’t be loaded.`;

  const retry = doc.createElement('button');
  retry.type = 'button';
  retry.className = 'cursor-pointer rounded-pill bg-accent px-5 py-2 font-semibold text-accent-ink';
  retry.textContent = 'Try again';
  retry.setAttribute('aria-label', `Try again to load ${label}`);
  retry.addEventListener('click', onRetry);

  const link = doc.createElement('a');
  link.href = href;
  link.textContent = `Open the ${label} page`;

  const actions = doc.createElement('div');
  actions.className = 'mt-4 flex flex-wrap items-center justify-center gap-4';
  actions.append(retry, link);
  box.append(text, actions);
  slot.append(box);
  return retry;
}

export function clearSlotError(slot: HTMLElement): void {
  slot.querySelector(':scope > .bf-slot-error')?.remove();
}

/** Resolves once every stylesheet a fragment links has loaded or failed, so it isn't shown unstyled first. */
export async function stylesheetsSettled(host: HTMLElement): Promise<void> {
  const links = [...(host.shadowRoot?.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]') ?? [])];
  await Promise.all(
    links.map(
      (link) =>
        link.sheet ??
        new Promise<void>((resolve) => {
          link.addEventListener('load', () => resolve(), { once: true });
          link.addEventListener('error', () => resolve(), { once: true });
        }),
    ),
  );
}
