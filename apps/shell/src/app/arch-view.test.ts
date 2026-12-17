import { afterEach, describe, expect, it } from 'vitest';
import type { DeploymentManifest } from '@befreeman/mfe-contract';
import { ArchitectureView } from './arch-view';
import { statusKey } from './mounts';
import type { RemoteStatus } from './mounts';

const manifest: DeploymentManifest = {
  v: 1,
  shell: { version: 's1' },
  content: { version: 'c', url: '/content/c.json' },
  ui: { version: 'u', entry: '/ui/u/ui.js' },
  remotes: {
    patents: {
      version: '4.0.0-p',
      entry: '/remotes/patents/p/remoteEntry.js',
      type: 'module',
      scope: 'bf_patents',
      framework: 'svelte',
    },
    skills: {
      version: '3.0.0-s',
      entry: '/remotes/skills/s/remoteEntry.js',
      type: 'script',
      scope: 'bf_skills',
      framework: 'react',
    },
  },
};

afterEach(() => document.body.replaceChildren());

function view(statuses: RemoteStatus[]) {
  document.body.innerHTML =
    '<span data-arch-shell></span><div data-slot="patents"></div><div data-slot="skills"></div>';
  const map = new Map(statuses.map((s) => [s.name, s]));
  const arch = new ArchitectureView(document, null, manifest, () => map);
  arch.refresh();
  return (name: string) => document.querySelector(`[data-slot="${name}"] > .bf-arch-label`) as HTMLElement;
}

describe('ArchitectureView labels', () => {
  it('labels a published summary with its name, framework, version, and "summary"', () => {
    const label = view([{ name: 'patents', version: '4.0.0-p', framework: 'svelte', state: 'summary' }]);
    expect(label('patents').textContent).toBe('patents · svelte · 4.0.0-p · summary');
    expect(label('patents').dataset['state']).toBe('summary');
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

  it('labels the site-wide agent slot as a panel, and leaves it unlabeled without its remote', () => {
    const withAgent: DeploymentManifest = {
      ...manifest,
      remotes: {
        ...manifest.remotes,
        agent: {
          version: '5.0.0-g',
          entry: '/remotes/agent/g/remoteEntry.js',
          type: 'script',
          scope: 'bf_agent',
          framework: 'react',
        },
      },
    };
    const panel = (m: DeploymentManifest, statuses: RemoteStatus[]) => {
      document.body.innerHTML = '<div data-slot="agent" data-view="panel"></div>';
      const map = new Map(statuses.map((s) => [statusKey(s.name, 'panel'), s]));
      new ArchitectureView(document, null, m, () => map).refresh();
      return document.querySelector<HTMLElement>('[data-slot="agent"] > .bf-arch-label');
    };
    expect(
      panel(withAgent, [{ name: 'agent', version: '5.0.0-g', framework: 'react', state: 'mounted' }])
        ?.textContent,
    ).toBe('agent · react · 5.0.0-g · panel');
    expect(
      panel(withAgent, [{ name: 'agent', version: '5.0.0-g', framework: 'react', state: 'summary' }])
        ?.textContent,
    ).toBe('agent · react · 5.0.0-g · panel · loads when used');
    expect(
      panel(withAgent, [{ name: 'agent', version: '5.0.0-g', framework: 'react', state: 'failed' }])
        ?.textContent,
    ).toBe('agent · panel · unavailable · tried 5.0.0-g');
    expect(panel(manifest, [])).toBeNull();
  });

  it("labels the agent's page slot and its panel from their own statuses", () => {
    document.body.innerHTML =
      '<main><div data-slot="agent" data-view="page"></div></main><div data-slot="agent" data-view="panel"></div>';
    const map = new Map<string, RemoteStatus>([
      ['agent', { name: 'agent', version: '5.0.0-g', framework: 'react', state: 'mounted' }],
      ['agent:panel', { name: 'agent', version: '5.0.0-g', framework: 'react', state: 'summary' }],
    ]);
    new ArchitectureView(document, null, manifest, () => map).refresh();
    const label = (view: string) =>
      document.querySelector(`[data-view="${view}"] > .bf-arch-label`)?.textContent;
    expect(label('page')).toBe('agent · react · 5.0.0-g');
    expect(label('panel')).toBe('agent · react · 5.0.0-g · panel · loads when used');
  });
});
