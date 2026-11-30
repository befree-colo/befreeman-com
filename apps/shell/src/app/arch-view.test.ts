import { afterEach, describe, expect, it } from 'vitest';
import type { DeploymentManifest } from '@befreeman/mfe-contract';
import { ArchitectureView } from './arch-view';
import type { RemoteStatus } from './mounts';

const manifest: DeploymentManifest = {
  v: 1,
  shell: { version: 's1' },
  content: { version: 'c', url: '/content/c.json' },
  ui: { version: 'u', entry: '/ui/u/ui.js' },
  remotes: {
    patents: { version: '4.0.0-p', entry: '/remotes/patents/p/remoteEntry.js', type: 'module', scope: 'bf_patents', framework: 'svelte' },
    skills: { version: '3.0.0-s', entry: '/remotes/skills/s/remoteEntry.js', type: 'script', scope: 'bf_skills', framework: 'react' },
  },
};

afterEach(() => document.body.replaceChildren());

function view(statuses: RemoteStatus[]) {
  document.body.innerHTML = '<span data-arch-shell></span><div data-slot="patents"></div><div data-slot="skills"></div>';
  const map = new Map(statuses.map((s) => [s.name, s]));
  const arch = new ArchitectureView(document, null, manifest, () => map);
  arch.refresh();
  return (name: string) => document.querySelector(`[data-slot="${name}"] > .bf-arch-label`) as HTMLElement;
}

describe('ArchitectureView labels', () => {
  it('labels a static remote-rendered view with its name, framework, version, and "static"', () => {
    const label = view([{ name: 'patents', version: '4.0.0-p', framework: 'svelte', state: 'static' }]);
    expect(label('patents').textContent).toBe('patents · svelte · 4.0.0-p · static');
    expect(label('patents').dataset['state']).toBe('static');
  });

  it('labels mounted, loading, and failed remotes as before', () => {
    const label = view([
      { name: 'patents', version: '4.0.0-p', framework: 'svelte', state: 'mounted' },
      { name: 'skills', version: '3.0.0-s', framework: 'react', state: 'failed' },
    ]);
    expect(label('patents').textContent).toBe('patents · svelte · 4.0.0-p');
    expect(label('skills').textContent).toBe('skills · unavailable · tried 3.0.0-s');
    const pending = view([]);
    expect(pending('skills').textContent).toBe('skills · react · 3.0.0-s · loading');
  });
});
