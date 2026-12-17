import type { DeploymentManifest } from '@befreeman/mfe-contract';
import { statusKey } from './mounts';
import type { RemoteStatus } from './mounts';

/**
 * Visitor-toggleable view that outlines every remote and labels it with its name,
 * framework, and deployed version (or "unavailable" with the attempted version).
 * A section shown from the HTML its remote published, with no JavaScript, is labeled "summary". The site-wide
 * agent slot is labeled "panel", and until its first use, "loads when used"; without its remote, it has no label.
 */
export class ArchitectureView {
  private enabled = false;

  constructor(
    private readonly doc: Document,
    private readonly button: HTMLButtonElement | null,
    private manifest: DeploymentManifest | null = null,
    private readonly statuses: () => Map<string, RemoteStatus> = () => new Map(),
  ) {
    button?.addEventListener('click', () => this.toggle());
  }

  setManifest(manifest: DeploymentManifest): void {
    this.manifest = manifest;
    this.refresh();
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  toggle(force?: boolean): void {
    this.enabled = force ?? !this.enabled;
    this.doc.documentElement.toggleAttribute('data-arch', this.enabled);
    this.button?.setAttribute('aria-pressed', String(this.enabled));
    this.refresh();
  }

  refresh(): void {
    const shellLabel = this.doc.querySelector<HTMLElement>('[data-arch-shell]');
    if (shellLabel) shellLabel.textContent = `shell · host · ${this.manifest?.shell?.version ?? 'dev'}`;
    for (const slot of this.doc.querySelectorAll<HTMLElement>('[data-slot]')) {
      const name = slot.dataset['slot'] ?? '?';
      const panel = slot.dataset['view'] === 'panel';
      const status = this.statuses().get(statusKey(name, slot.dataset['view']));
      const entry = this.manifest?.remotes[name];
      if (panel && !entry && !status) {
        slot.querySelector(':scope > .bf-arch-label')?.remove();
        continue;
      }
      let label = slot.querySelector<HTMLElement>(':scope > .bf-arch-label');
      if (!label) {
        label = this.doc.createElement('span');
        label.className = 'bf-arch-label';
        slot.prepend(label);
      }
      const framework = entry?.framework ?? status?.framework ?? 'unknown';
      const version = entry?.version ?? status?.version ?? 'n/a';
      label.dataset['state'] = status?.state ?? 'pending';
      const waiting = panel ? ' · loads when used' : ' · summary';
      const suffix = status?.state === 'mounted' ? '' : status?.state === 'summary' ? waiting : ' · loading';
      const kind = panel ? ' · panel' : '';
      label.textContent =
        status?.state === 'failed'
          ? `${name}${kind} · unavailable · tried ${version}`
          : `${name} · ${framework} · ${version}${kind}${suffix}`;
    }
  }
}
