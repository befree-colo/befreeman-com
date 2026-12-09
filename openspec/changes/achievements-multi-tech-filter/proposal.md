# Proposal

## Why

The achievements page's Technology filter shows every technology used on any achievement as one flat, unsorted row of
about 60 chips, and only one can be selected at a time. Visitors have to scan the whole row to find a technology, and
can't ask a common question such as "show me Vue or Angular work". Jira TODOS-93 asks for a filter that's easier to scan
and allows several technologies.

A searchable multi-select is a control any section could use, and the site exists to show independently built remotes
sharing one design system. So the control is built once as a shared component, not as markup inside one remote.

## What Changes

Owned by **`libs/ui-components`** (the shared design-system components) and the **achievements remote**
(`apps/remote-achievements`). The shell, the pre-rendered fallback and the other remotes don't change.

- **New shared component `bf-chip-picker`** in `libs/ui-components`, framework-agnostic like the other `bf-` components:
  - shows the options the host chooses as inline toggle chips, with an optional count on each;
  - a **"More (N)"** button opens a panel with every option under its group heading, plus a search box that narrows
    the list as you type;
  - **several options can be selected**, and selected options appear as **removable chips** in a "Selected" line,
    with a **Clear** action that empties the selection;
  - fires one change event carrying the new selection, and its wording (label, button, search, count noun) is set by
    the host;
  - keyboard and screen-reader accessible, and part of the component catalog's axe check in both modes.
- **The achievements remote** replaces its single-select chip row with the picker and keeps the domain logic:
  - the **8 technologies used on the most achievements** go first, with their achievement counts, and the panel
    groups every technology by skill category (Languages & Frameworks, Core Concepts, Tools & Platforms);
  - an achievement matches if it has **any** selected technology, and the Role filter still narrows the result;
  - the URL keeps the selection as **`?tech=a,b`**, and existing `?tech=a` links (such as the skills page's) keep
    working;
  - on each card, the chips for **every selected technology come first**;
  - the empty state's "Clear filters" still removes the technologies and the role together.
- **Release order:** the `ui` artifact with `bf-chip-picker` reaches staging and production before the achievements
  remote that uses it.

Out of scope: using the picker in the timeline, skills or patents remotes, the Role filter's design, and the home
page's featured list (which has no filters).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: the shared components gain a chip picker (a searchable, grouped multi-select of chips), with its
  keyboard and screen-reader behaviour.
- `career-showcase`: the "Achievements and case studies" requirement changes from filtering by one technology to
  filtering by several, matching any, with the most-used technologies first and every technology grouped by skill
  category.

## Impact

- `libs/ui-components`: a new `src/components/chip-picker.ts`, registered in `register.ts` (`TAGS`, `registerAll`), its
  types in `types.ts`, the Custom Elements Manifest and the generated React, Vue and DOM typings (`nx run
  ui-components:manifest`), a README row and usage snippets, and browser tests including the catalog axe check.
- `apps/remote-achievements/src/app/store.ts`: the technology filter becomes a list parsed from `?tech=a,b`, with
  any-match filtering, per-technology counts, the top-8 list, grouping by category, the picker's options, and
  matched-first card chips.
- `apps/remote-achievements/src/app/list.component.ts`: the Technology row becomes one `<bf-chip-picker>` fed from the
  store.
- `apps/remote-achievements/src/app/components.test.ts`: tests for the store, the URL format, backward compatibility
  and the wiring to the picker. The picker's own behaviour is tested in `libs/ui-components`.
- `apps/e2e`: the specs that click a technology chip by name pick one from the top 8 or open the panel, plus a
  two-technology URL test and a panel test.
- Budgets: the panel's styles ship in `ui.js` with the other shared components, not in the achievements remote's
  stylesheet, so its 15,000-byte CSS budget isn't affected.
- No content, schema, contract or shell changes. The content bundle already carries `skillCategories`.
