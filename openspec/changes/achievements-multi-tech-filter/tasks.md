# Tasks

## 1. Filter state in the store (`apps/remote-achievements/src/app/store.ts`)

- [x] 1.1 Replace `techFilter` with `selectedTechs`: parse `?tech=` on commas (decoded, trimmed, de-duplicated) and keep only ids used on an achievement; verify unit tests cover `tech=a`, `tech=a,b`, `tech=a%2Cb`, a duplicate, and an unknown id being dropped
- [x] 1.2 Add `techCounts`, `topTechs` (`TOP_TECH_LIMIT = 8`, count descending, ties in skills list order) and `techGroups` (from `skillCategories`, skills list order, empty categories dropped); verify unit tests check the top-8 order and counts against the real content bundle, and that every used technology appears in exactly one group
- [x] 1.3 Change `visible` to any-match on `selectedTechs` combined with the role filter; verify a test that selecting two technologies lists the union of their achievements, narrowed by a role
- [x] 1.4 Add `toggleTech`, `removeTech` and `clearFilters`, writing `?tech=a,b` with literal commas through the replacing `nav:request`; verify tests assert the published path for adding, removing the last technology (the `tech` parameter is gone) and clearing with a role set
- [x] 1.5 Change `cardChips` to put every selected technology the card has first, in the card's own order; update the existing "filtered technology first" test and add one for two selected technologies on a card with more than `CARD_CHIP_LIMIT + 1` technologies
- [x] 1.6 Rework the URL-driven unit tests that used `tech=cloudflare`: reach the empty state with a real technology and a role that never used it, and assert an unknown id is ignored; verify `pnpm nx test remote-achievements` passes

## 2. Shared `bf-chip-picker` (`libs/ui-components`)

- [x] 2.1 Add `src/components/chip-picker.ts` (extends `BfElement`) with the `options`, `inline`, `groups` and `selected` properties, the wording attributes, and `ChipPickerChangeDetail`; register it in `register.ts` (`TAGS`, `registerAll`) and export its types from `types.ts`; verify the registration test lists `bf-chip-picker` and `whenAllDefined` resolves
- [x] 2.2 Render the inline chips (from `inline`, with counts and the hidden count noun) and the Selected line (a Remove button per selected value, and Clear); self-update `selected` and fire `bf-change` on toggle, remove and Clear, but not when the host sets `selected`; verify browser tests for toggling two options (event order and payload), removing one, Clear, a host-set selection firing nothing, and the accessible names "<label>, <count> <noun>" and "Remove <label>"
- [x] 2.3 Add the "More (N)" button and the panel: groups in `groups` order with headings (empty ones hidden), a labelled search box filtering by label ignoring case, a no-match message, and selection in the panel keeping it open; verify browser tests for grouping and order, a partial case-different search, no matches, and a panel selection that stays visible in the Selected line after closing
- [x] 2.4 Keyboard behaviour: `aria-expanded` and `aria-controls` on the button, focus to the search box on open, and Escape or the button closing the panel and returning focus to the button; verify browser tests using `deepActiveElement` for both close paths
- [x] 2.5 Add an open picker with counts and a selection to the component catalog; verify the catalog axe test passes in light and dark mode
- [x] 2.6 Run `nx run ui-components:manifest` to update `custom-elements.json` and the React, Vue and DOM typings, add the README row and per-framework usage snippets; verify `pnpm nx run ui-components:typecheck`, the stale-typings test and `readme-snippets.test.ts` pass
- [x] 2.7 Build `ui.js` and run `pnpm nx run ui-components:verify-artifact`; verify it passes and the artifact defines `bf-chip-picker`

## 3. Achievements remote uses the picker (`apps/remote-achievements`)

- [x] 3.1 Add `pickerOptions` (every used technology with label, count and category, in skills list order), `pickerInline` (the top-8 values) and `pickerGroups` (category ids and names) to the store, and a public `setTechs`; verify unit tests check their contents against the content bundle
- [x] 3.2 Replace the hand-built Technology row and panel in `list.component.ts` with one `<bf-chip-picker>` bound to the store (`count-noun="achievements"`, `more-label="More technologies"`, `label="Technology"`), handling `bf-change` with `setTechs`; remove the remote's panel, search and focus code; verify the remote no longer contains a `tech-panel` or search input of its own
- [x] 3.3 Replace the remote's panel, search and keyboard tests with wiring tests: the picker gets the expected `options`, `inline`, `groups` and `selected` (including from `?tech=a,b`); a `bf-change` with two values updates the list and publishes `?tech=a,b`; one with `[]` removes `tech` and keeps `role`; the empty state's "Clear filters" removes both; verify `pnpm nx test remote-achievements` passes
- [x] 3.4 Check the filter with `pnpm dev` in light and dark themes and at phone width: chips wrap, there's no horizontal overflow, and focus rings show inside the picker

## 4. End-to-end, budgets and release

- [x] 4.1 Update `apps/e2e` (`topTechs` fixture, `routing.spec.ts`, `responsive.spec.ts`) for the picker: click a top-8 chip by its label with count, select two technologies and check `?tech=<a>,<b>` and the result count, open "More technologies", search, select a technology outside the top 8 and close with Escape; verify `pnpm nx run e2e:e2e` passes, including the budget tests and the skills remote's `?tech=<id>` button test
- [x] 4.2 Run `pnpm nx run-many -t test,typecheck,lint` and verify everything passes
- [x] 4.3 Run `openspec validate achievements-multi-tech-filter --strict` and verify it passes before archive

## Workflow follow-up

- Commit with `TODOS-93` in each subject, open the PR, and comment the PR link on TODOS-93.
- After merge, publish and promote `ui` to staging before the achievements remote. Check the filter on staging, then promote both to production in the same order.
- Archive this change (syncing both spec deltas) and move TODOS-93 to Done.
