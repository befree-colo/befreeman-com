import type { BfTag } from '@befreeman/ui-components/types';
import { withTimeout } from './timeout';

/**
 * Every tag ui.js defines. The shell can't import the runtime `TAGS`, so the checks below keep this list in step.
 * The shell mounts no remote until all of them are defined, so `ui` can't be rolled back to a version missing one
 * (see "Roll back" in docs/operations.md).
 */
export const UI_TAGS = [
  'bf-button',
  'bf-card',
  'bf-chip',
  'bf-chip-picker',
  'bf-dialog',
  'bf-theme-toggle',
] as const satisfies readonly BfTag[];
/** Fails to compile if the library gains a tag this list is missing. */
const everyTagListed: [Exclude<BfTag, (typeof UI_TAGS)[number]>] extends [never] ? true : false = true;
void everyTagListed;

/**
 * Load the shared component library once (it registers every bf-* tag) and resolve
 * when all tags are defined. Remotes are mounted only after this resolves.
 */
export async function loadUi(
  entry: string,
  timeoutMs: number,
  importer: (url: string) => Promise<unknown> = (url) => import(/* webpackIgnore: true */ url),
): Promise<void> {
  await withTimeout(
    (async () => {
      await importer(entry);
      await Promise.all(UI_TAGS.map((t) => customElements.whenDefined(t)));
    })(),
    timeoutMs,
    'ui components',
  );
}
