# Proposal

## Why

TODOS-67 was written to delete the shell's copies of section markup once every remote published its own views. TODOS-64, 65 and 66 already removed every renderer it names (`achievementsList`, `achievementDetail`, `timelineList`, `skillsList`, `patentsList`, `sectionHead`), and the specs already say a remote's pre-rendered markup comes from that remote. The `add-patents-page` change it mentions was archived on 2026-11-26.

What remains is the machinery for the old arrangement: a remote could opt out of remote rendering and show shell-rendered fallback markup instead. No remote uses that path now, but the code keeps it alive in five places, and the release tool still accepts a remote with no server-render entry without complaint. A future remote could be added that way by mistake, and the shell would quietly show nothing in its slot. This change removes the path and makes remote rendering a requirement for every remote.

## What Changes

- **Remote rendering is required.** The `REMOTE_RENDERED` list and `isRemoteRendered()` in `@befreeman/mfe-contract/render` go away. Every registered remote is treated as remote-rendered.
- **BREAKING (release tool):** a remote version with no server-render entry (`ssr/render.mjs`) now fails the release with `render-failed`, naming the remote and version, instead of being skipped. `EnsureResult.skipped` is removed. No live or recent remote version lacks an entry. Rolling a remote back to before its remote-rendered release already wasn't supported (see the rollback floor in `docs/operations.md`); now the release tool refuses it.
- **Shell slots carry no fallback markup.** `slot()` in `libs/page-templates/src/views.ts` always renders an empty slot marked with its view. The `[data-prerendered]` branch and its unused parameters are removed.
- **The shell's mount path loses the `[data-prerendered]` handling.** When a remote fails, the shell keeps the server-rendered view if there is one (unchanged), and otherwise shows the "unavailable" notice (unchanged).
- **Tests stop describing the old arrangement.** Shell, Worker and release tests that build slots with `[data-prerendered]` markup, or a remote without a render entry, are rewritten to use server-rendered or empty slots.
- **Docs and project instructions match.** `CLAUDE.md` stops listing "the pre-rendered fallback markup inside each remote's slot" as something the shell owns, and says a new remote needs a server-render entry. Two passages in `docs/operations.md` that say "pre-rendered fallback" now say "server-rendered view".

Out of scope: the date helpers `formatDate` and `formatYearMonth` in `libs/page-templates/src/html.ts` stay. They're no longer used by any shipped code, only by tests, but they aren't section markup. The `/patents` layout shift on phones and the `/skills` heading-order issue found during TODOS-66 aren't part of this change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `remote-rendering`: every remote must provide a server-render entry, and a release fails when one doesn't, instead of a remote opting in.
- `microfrontend-composition`: the "Content sections are remotes" scenarios stop referring to a pre-rendered fallback slot, and say the remote's own server-rendered view carries its markup and section headings.

## Impact

- **Owner:** no remote's output changes. The work is in shared code (`libs/mfe-contract`, `libs/page-templates`), the shell's mount manager, and the release tool. No section markup moves into the shell, so the CLAUDE.md rule on remotes holds.
- **Code:** `libs/mfe-contract/src/render.ts`, `libs/page-templates/src/{views,routes}.ts`, `apps/shell/src/app/mounts.ts`, `tools/release/src/{fragments,smoke}.ts`, and their tests, plus Worker test fixtures in `apps/edge/test/`.
- **Pages:** the pre-rendered HTML doesn't change. The prerender snapshot must stay the same.
- **Release:** a remote without a render entry is refused. No change for any remote today.
- **Docs:** `CLAUDE.md`, `docs/operations.md`.
