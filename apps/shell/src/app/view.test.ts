import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CareerContentBundle } from '@befreeman/content';
import { matchRoute } from '@befreeman/page-templates';
import { createContentLoader } from './content-loader';
import { createView } from './view';

const bundle = {
  profile: { name: 'Ada', headline: 'Engineer', valueStatement: 'I build things' },
  achievements: [{ id: 'cloud-move', title: 'Moved it to the cloud' }],
} as unknown as CareerContentBundle;

beforeEach(() => {
  vi.restoreAllMocks();
  document.title = 'as served';
  document.body.innerHTML =
    '<span data-brand> Ada </span><main id="main" data-route-path="/"><p>pre-rendered</p></main>';
});

function setup(fetchBundle: () => Promise<CareerContentBundle> = async () => bundle) {
  const fetched = vi.fn(fetchBundle);
  const reload = vi.fn();
  return {
    fetched,
    reload,
    view: createView({ doc: document, content: createContentLoader(fetched), reload }),
  };
}
const main = () => document.getElementById('main')!;

describe('view', () => {
  it('keeps the page it arrived with, and loads no content for a direct visit to the home page', async () => {
    const { view, fetched } = setup();
    expect(await view.render(matchRoute('/'), true)).toBe(main());
    expect(main().textContent).toBe('pre-rendered');
    expect(document.title).toBe('as served');
    expect(fetched).not.toHaveBeenCalled();
  });

  it('renders a section page without waiting for the content', async () => {
    const { view } = setup(() => new Promise(() => undefined));
    await view.render(matchRoute('/timeline'), false);
    expect(main().querySelector('[data-slot="timeline"][data-view="page"]')).not.toBeNull();
    expect(main().dataset['routePath']).toBe('/timeline');
    expect(document.title).toBe('Career timeline · Ada');
  });

  it('sets an achievement’s title once the content arrives', async () => {
    let arrive: (b: CareerContentBundle) => void = () => undefined;
    const { view } = setup(() => new Promise((r) => (arrive = r)));
    await view.render(matchRoute('/achievements/cloud-move'), false);
    expect(document.title).toBe('Achievements · Ada');
    arrive(bundle);
    await vi.waitFor(() => expect(document.title).toBe('Moved it to the cloud · Ada'));
  });

  it('does not set a late title on the page that replaced it', async () => {
    let arrive: (b: CareerContentBundle) => void = () => undefined;
    const { view } = setup(() => new Promise((r) => (arrive = r)));
    await view.render(matchRoute('/achievements/cloud-move'), false);
    await view.render(matchRoute('/skills'), false);
    arrive(bundle);
    await new Promise((r) => setTimeout(r, 5));
    expect(document.title).toBe('Skills · Ada');
  });

  it('renders the home page from the content on in-app navigation', async () => {
    const { view } = setup();
    main().dataset['routePath'] = '/skills';
    const clear = vi.fn(async () => undefined);
    await view.render(matchRoute('/'), false, clear);
    expect(clear).toHaveBeenCalledOnce();
    expect(main().querySelector('h1')?.textContent).toBe('Ada');
    expect(main().querySelectorAll('[data-slot][data-view="summary"]')).toHaveLength(4);
    expect(document.title).toBe('Ada · Engineer');
  });

  it('loads the home page from the server when the content is unavailable, leaving the old view in place', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { view, reload } = setup(async () => Promise.reject(new Error('offline')));
    const clear = vi.fn(async () => undefined);
    expect(await view.render(matchRoute('/'), false, clear)).toBeNull();
    expect(reload).toHaveBeenCalledOnce();
    expect(clear).not.toHaveBeenCalled();
    expect(main().textContent).toBe('pre-rendered');
  });

  it('gives up a render that a newer navigation overtook', async () => {
    let arrive: (b: CareerContentBundle) => void = () => undefined;
    const { view } = setup(() => new Promise((r) => (arrive = r)));
    const home = view.render(matchRoute('/'), false);
    await view.render(matchRoute('/skills'), false);
    arrive(bundle);
    expect(await home).toBeNull();
    expect(main().querySelector('[data-slot="skills"]')).not.toBeNull();
  });
});
