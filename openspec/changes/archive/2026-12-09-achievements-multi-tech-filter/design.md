# Design

## Context

The achievements remote (Angular, zoneless, signals) renders the list in the browser only. It has no server-render
entry, and the shell's pre-rendered fallback (`libs/page-templates`) doesn't include the filters.

Shared components live in `libs/ui-components` as Lit custom elements extending `BfElement`, which adopts one shared
Tailwind sheet. They're built into `ui.js`, released and rolled back as the manifest entry `ui`, and defined by the
shell before any remote mounts (`whenAllDefined` over `TAGS`). Remotes import only types. The React, Vue and DOM
typings are generated from the Custom Elements Manifest, and a test fails if they're stale. `bf-chip` is a toggle
button with `aria-pressed` that fires `bf-toggle`. Browser tests run the catalog through axe in both modes.

Today `AchievementsStore` reads one technology from `?tech=`, lists every used technology, and writes the query with a
replacing `nav:request`. The content bundle carries `skillCategories` and each `Skill` has a `category`.

See proposal.md for the motivation and the two spec deltas for the behaviour.

## Goals / Non-Goals

**Goals:**
- One generic, framework-agnostic `bf-chip-picker` that knows nothing about achievements, usable as-is from the
  Angular, Vue and React remotes.
- Keep all achievements filter state in the store as signals derived from the URL, so a link or a reload restores it.
- Keep the existing `?tech=<id>` links from the skills remote and the e2e tests working.

**Non-Goals:**
- No change to the Role filter, which stays as `bf-chip`s.
- No "match all" mode, and no single-select mode on the picker.
- No adoption of the picker in other remotes in this change.

## Decisions

### `bf-chip-picker`: a self-updating component the host can override

Like `bf-chip`, the picker updates its own `selected` when the visitor acts and then fires `bf-change` with
`{ selected: string[] }`. Setting `selected` from the host replaces the selection and doesn't fire an event. The
achievements remote binds `selected` from the URL-derived store, so the URL stays the source of truth.

*Alternative:* a fully controlled component that never changes its own state. Rejected: it's inconsistent with
`bf-chip`, and hosts that don't round-trip through a store would see clicks do nothing.

### Data in, wording in, one event out

- **`options`** (property): `{ value, label, count?, group? }[]`, in display order for the panel.
- **`inline`** (property): the values shown as inline chips, in order. When unset, every option is inline and there's
  no "More" button. Taking values rather than a number lets the host choose which options lead (the achievements remote
  passes its top 8 by count) while the panel keeps the full list in category order.
- **`groups`** (property, optional): `{ id, label }[]` giving the panel's group order and headings. Options without a
  `group` go under one unlabelled section.
- **`selected`** (property): the selected values, in selection order.
- **Wording attributes**, all with English defaults: `label` ("Filter"), `more-label` ("More"), `search-label`
  ("Search"), `selected-label` ("Selected"), `clear-label` ("Clear"), `count-noun` (e.g. "achievements"; omitted, the
  count reads as a bare number), `count-noun-one` (the singular, e.g. "achievement", read after a count of one),
  `empty-label` ("No matches").
- **Event:** `bf-change` → `ChipPickerChangeDetail { selected: string[] }`, bubbling and composed like `bf-toggle`.

Arrays go in as properties, which Angular (`[options]`), Vue (`:options` / `.prop`) and React 19 all set on custom
elements. The README gets a usage snippet per framework, which `nx typecheck ui-components` compiles.

*Alternatives:*
- **Slotted `bf-chip` children.** Rejected: the panel needs the full list, its groups and search, so the component
  would have to read and clone light-DOM children.
- **A JSON attribute.** Rejected: string round-tripping for data hosts already hold as arrays.

### Inside the picker: reuse `bf-chip`, an inline disclosure panel

The inline chips and the panel's options are `bf-chip interactive` elements in the picker's shadow root, so the look
and `aria-pressed` semantics match the rest of the site. The "More" button is a native `<button aria-expanded>`,
with `aria-controls` naming the panel while it's open. The panel holds a labelled `<input type="search">` and one `<section aria-labelledby>` per group.
Opening it moves focus to the search box. Remove moves focus to the next remove button, else Clear; Clear, or
removing the last selection, moves it to the first inline chip, else the More button, so focus never drops to the
page. Escape, or the button again, closes it and returns focus to the button (Lit's
`updateComplete` sequences the focus after render). The search text is internal state and is cleared on close.

*Alternatives:*
- **`bf-dialog`.** Rejected: a modal covers the results, so visitors can't watch the list change as they pick.
- **An ARIA combobox with a listbox.** Rejected: much more keyboard and focus work, and it hides every option until
  opened.
- **Native `<details>`.** Rejected: no Escape or focus handling.

### Selected line, Remove and Clear

When the selection isn't empty, a "Selected" line shows each selected option as an accent pill with a native
`<button aria-label="Remove <label>">`, followed by a Clear button. Clear empties only the picker's selection. The
achievements empty state keeps its own "Clear filters", which removes the technologies and the role.

### Accessible counts

An option with a count renders `label`, the count in a muted span, and a visually hidden " <count-noun>", so it reads
as "Vue, 6 achievements". The remote's existing `aria-live="polite"` result count announces changes. The picker
doesn't announce on its own, to avoid double announcements.

### Achievements remote: the store feeds the picker

The store keeps the logic already built:
- `selectedTechs` parsed from `?tech=` (commas split, trimmed, de-duplicated, unknown ids dropped);
- `techCounts` over all achievements, so counts and order stay put while filtering;
- `topTechs` (8 by count, ties in skills list order);
- `techGroups` from `skillCategories`;
- any-match `visible`;
- `?tech=a,b` written with literal commas through the replacing `nav:request`;
- matched-first `cardChips`.

It adds `pickerOptions` (every used technology with its count and category, in skills list order) and
`pickerInline` (the top-8 values). The template binds them, plus `groups` from the categories, `selected` from
`selectedTechs`, `count-noun="achievements"` and `more-label="More technologies"`, and handles `bf-change` with
`setTechs(detail.selected)`. The hand-built panel markup and its focus handling are removed from the remote.

## Risks / Trade-offs

- [An achievements release that uses `bf-chip-picker` running against an older `ui` leaves the element un-upgraded,
  and the Technology filter disappears] → Release `ui` to staging and production first. The tasks check the staging
  manifest's `ui` version before promoting achievements.
- [The shell waits for `bf-chip-picker` like every other tag, so rolling `ui` back below this release leaves every
  section on its pre-rendered fallback] → Accepted: `ui` can't be rolled back below this release. docs/operations.md
  says so under "Roll back", and the shell's `UI_TAGS` comment points there. Roll the achievements remote back on its
  own if needed.
- [Adding the tag to `TAGS` makes the shell wait for it] → It ships in the same `ui.js`, so it's defined in the same
  tick as the other tags.
- [The e2e tests click technology chips by accessible name, which now includes the count and lives inside the picker's
  shadow root] → Playwright's role queries pierce open shadow roots. The tests use the top 8's exact labels.
- [`ui.js` grows by the picker's code and styles] → It's covered by the pages' script budgets, which the e2e budget
  tests check.
- [Counts never change as filters change] → Deliberate. The result count shows the live total.

## Migration Plan

1. Merge, which builds every artifact.
2. Publish and promote `ui` on staging, then the achievements remote. Check the filter on staging.
3. With approval, promote both to production in the same order.

`ui` can't be rolled back below this release afterwards (see Risks).

Old `?tech=<id>` links keep working, so nothing needs migrating. A multi-technology link opened on an older achievements
remote shows the empty state with "Clear filters", because the old version reads `a,b` as one unknown id.

## Future Enhancements

- **Close the panel when the More button goes away.** If a host changes `options` or `inline` while the panel is open
  so that every option is inline, the button disappears and the panel stays open with nothing to close it but Escape.
  The achievements remote never does this (its options don't change after mount). A fix would close the panel in
  `willUpdate` when nothing is left for it.
