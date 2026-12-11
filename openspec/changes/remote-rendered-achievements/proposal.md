# Proposal

Jira: TODOS-66 (story under TODOS-6). Owning remote: **achievements** (Angular). Builds on the remote-rendered views from TODOS-64 (patents) and TODOS-65 (timeline, skills). Follow-up: TODOS-67 (remove the shell's fallback support once no remote needs it).

## Why

Achievements is the last section whose crawlable HTML the shell writes. `achievementsList` and `achievementDetail` in `libs/page-templates` are string-template copies of what the Angular remote renders, so the two drift, and a content release doesn't refresh them. Unlike the other remotes, achievements also has a page per entry (`/achievements/<id>`), which the fragment contract can't express yet: it stores one `page` fragment per remote.

The home page should also show what the site is about: sections published independently and composed at runtime. Each remote's `summary` already is a small, separately published artifact, but the shell doesn't treat it as one. If a summary is missing, the shell downloads the whole remote instead. While one loads, the visitor sees an empty space. The shell also downloads the full content bundle on every page, including the home page, which doesn't need it.

## What Changes

- **Sub-pages in the fragment contract.** A remote's server-render entry can list the sub-pages it has for a content bundle. Each gets its own `page` fragment, which the release tool stores, the Worker serves and the shell fetches. Remotes without sub-pages are unaffected.
- **The achievements remote renders its own HTML**, with two views:
  - `summary` (JavaScript `never`): the "Selected work / Achievements" heading and introduction, the featured achievements as linked cards, and the "See all achievements" link.
  - `page` (JavaScript `visible`): on `/achievements`, the heading, introduction and every achievement; on `/achievements/<id>`, that achievement's detail.
- **Server-rendered links are real links.** `bf-card` and `bf-button` only become links once their JavaScript runs. The server markup uses plain links in their place, so `/achievements` still links to every detail page without JavaScript.
- **The shell stops rendering achievements.** `achievements` joins `REMOTE_RENDERED`, its slots are emptied, and `achievementsList`, `achievementDetail`, `sectionHead` and their helpers are deleted.
- **The home page is composed from published summaries only.** It never loads a remote's page code, even when a summary is missing. This applies to all four sections.
- **Page data loads separately.** The shell fetches the content bundle when a visitor opens a section page (or the contact dialog), not on the home page.
- **Placeholders.** A section whose HTML hasn't arrived shows a skeleton of about its final size. The Worker still fills summaries into the first response, so visitors see skeletons on in-app navigation, or when a summary was missing from that response.
- **Errors.** A summary that can't be loaded shows "Achievements couldn't be loaded" in its place, with a "Try again" button and a link to the section's page. The other sections are unaffected.
- **The architecture view labels home sections "summary"** instead of "static", with the remote's name, framework and version.
- **Faster fragment storage checks.** Nineteen detail pages would add minutes to each deploy at one Wrangler process per storage call. The release tool checks and writes fragments in parallel, and remembers the ones it has already seen.
- **Page weight budgets** are re-measured in this change, with Lighthouse run before the pull request. Last time that gap blocked the staging deploy.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `remote-rendering`: adds fragments for a remote's sub-pages, links that work in server-rendered views, and placeholders. Summaries never need JavaScript. "Missing fragments degrade to client rendering" now applies to `page` views only and covers sub-pages; a missing summary shows an error instead.
- `career-showcase`: adds "Achievements preview on the home page".
- `discoverability`: "Pre-rendered content pages" covers the achievements list and its links, and content releases refresh achievement pages.
- `microfrontend-composition`: "Pre-rendered markup comes from the section's remote" now holds for every remote, with no shell-supplied fallback. Adds "Home page composes published summaries". The failure, architecture view and shell ownership requirements cover summaries, placeholders and errors.

## Impact

- **Contract:** `libs/mfe-contract`. `RenderEntry` gains an optional `subPaths`. `fragmentKey`, `fragmentUrl` and the `bf-slots` meta carry an optional sub-path. `REMOTE_RENDERED` gains `achievements`.
- **Achievements remote:** `apps/remote-achievements`. A server-render entry and second rspack build, a summary component, section headers, and server variants of the cards, the button link and the filters. New dependency: `@angular/platform-server` 22.2.6, used only in the server build.
- **Release tool:** `tools/release`. Renders sub-page fragments, with parallel storage calls.
- **Worker and compose server:** `apps/edge` and `apps/e2e/src/compose-server.ts` serve and fill sub-page fragments.
- **Shell:** `apps/shell` requests the route's sub-page fragment on in-app navigation, loads the content bundle on demand, and gains the placeholder, error and retry states. `libs/page-templates` loses the achievements templates. Page titles and metadata stay in `tools/prerender`, which also writes the contact dialog's links.
- **Other remotes:** no code changes. Timeline, skills and patents get the new home page behavior from the shell.
- **Out of scope:** removing the shell's fallback support (`[data-prerendered]`, `REMOTE_RENDERED`), which is TODOS-67; publishing a new achievement's own page without a shell release; and running Lighthouse on pull requests.
