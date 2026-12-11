import type { CareerContentBundle } from '@befreeman/content';

/** Loads the career content when something first needs it. The home page doesn't. */
export interface ContentLoader {
  /** The bundle, fetched once and shared. A failed fetch is forgotten, so the next caller tries again. */
  load(): Promise<CareerContentBundle>;
}

export function createContentLoader(fetchBundle: () => Promise<CareerContentBundle>): ContentLoader {
  let pending: Promise<CareerContentBundle> | null = null;
  return {
    load() {
      if (!pending) {
        const request = fetchBundle();
        pending = request;
        request.catch(() => {
          if (pending === request) pending = null;
        });
      }
      return pending;
    },
  };
}
