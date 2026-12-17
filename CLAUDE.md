# CLAUDE.md

## Jira keys on every branch, commit, and pull request

Work is tracked in Jira project `TODOS` (site gobefree.atlassian.net), under epic TODOS-6, with the `befreeman` label. Jira links code to an issue only when the issue key appears in the branch name, commit message, or pull request title, so every one of them MUST start with the key.

- **Branches:** `<KEY>-<short-kebab-description>`, e.g. `TODOS-59-deploy-from-github-actions`. No `fix/`, `docs/` or other prefix in front of the key.
- **Commits:** the subject line starts with the key and a space, e.g. `TODOS-59 Record the staging verification`. Every commit on the branch, including fixups and merge commits you write.
- **Pull requests:** the title starts with the key, e.g. `TODOS-59 Deploy from GitHub Actions`.

Which key to use:

- Use the most specific issue the change belongs to (a subtask over its story, a story over the epic).
- If no issue fits, find or create one before branching. Ask first if it isn't clear which story it belongs under.
- A change that spans several issues uses the main one in the branch name. Mention the others in the commit body.

Before committing, check `git branch --show-current` matches the convention. If a branch was created without a key, rename it before pushing (`git branch -m <KEY>-<description>`).

## Everything outside the shell is a micro-frontend

The site's point is runtime composition of independently built remotes, and the `microfrontend-composition` spec requires it ("Content sections are remotes"). Any new page or section that presents career content MUST be a remote, never markup the shell renders on its own.

- **The shell owns only:** the header and navigation, the footer and contact path, the theme, the home page hero, routing, the not-found page, the architecture view, the loading and error states of each remote's slot, and the placement of the site-wide slot (the agent's panel, after the footer on every page). It never renders section markup inside a slot, the site-wide one included: the agent's launcher and panel belong to the agent remote.
- **A new content page means a new remote,** or a new route in an existing remote. It owns its prefix in `libs/page-templates/src/routes.ts`, is listed in `REMOTE_REGISTRY` (`libs/mfe-contract/src/registry.ts`) and the release tool's `PROJECT_ARTIFACTS`, mounts through `defineRemote`, and publishes its views as HTML through a server-render entry (`src/ssr.ts` or `src/ssr.tsx`, built to `ssr/render.mjs`). The release tool refuses a remote version without one.
- **Section labels belong to the section.** A section's eyebrow, heading and introduction are rendered by its remote, in both its server-rendered and mounted views, so they stay inside the slot. Don't put them in shell markup around the slot.
- **When planning,** state which remote owns the change in the proposal and design. "A shell page with no remote" is not an acceptable option. If a change seems to need one, stop and ask.

## Formatting is Prettier's, and CI enforces it

`pnpm format:check` runs in CI on every pull request and on main, and fails the build on any unformatted file. Don't wrap lines by hand to a width of your own: the config (`.prettierrc.json`, 110 columns) decides.

- **Before committing,** run `pnpm format` (or `pnpm exec prettier --write <files>`). The pre-commit hook (`simple-git-hooks` + `lint-staged`, installed by `pnpm install`) also formats staged files.
- **Generated files** (`libs/design-system/css`, `libs/ui-components/types` and `custom-elements.json`, the OpenSpec skills in `.agents` and `.claude`) are in `.prettierignore`: their generators own them, and tests compare them with fresh output.
- **Code inside template literals is never formatted** (`embeddedLanguageFormatting: off`): the `html` templates' whitespace is their output.
- If `pnpm format:check` fails straight after `pnpm format`, Prettier is unstable on that code: restructure the statement rather than reformatting it by hand.
