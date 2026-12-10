# Proposal

Jira: TODOS-65 (story under TODOS-6). Owning remotes: **timeline** (Vue) and **skills** (React). Builds on the remote-rendered previews contract from the patents pilot (TODOS-64). Follow-ups: TODOS-66 (achievements) and TODOS-67 (remove the shell's remaining section renderers).

## Why

The shell still writes the crawlable HTML for the Timeline and Skills sections. `timelineList` and `skillsList` in `libs/page-templates` are string-template copies of what the remotes render, and their headings are shell markup around the slots. So the two copies drift, a content release doesn't refresh them, and the remotes can't change their own markup without a shell release. The patents pilot proved the contract end to end, so these two remotes can move onto it with no new platform work.

The home page also shows both sections at full size today: every role in an expandable timeline and the whole skills radar, the same as `/timeline` and `/skills`. Like Patents, each becomes a short preview that needs no JavaScript and links to its page.

## What Changes

- **Timeline remote** gets a server-render entry, built to `ssr/render.mjs` with a standalone `styles.css`, and two views:
  - `summary` (JavaScript `never`): the "Career / Timeline" heading and introduction, the three most recent roles (dates, title, company, summary), and a "See full timeline" link to `/timeline`.
  - `page` (JavaScript `visible`): the heading and introduction, then the existing interactive timeline. The Vue remote takes over the server markup when the slot scrolls into view.
- **Skills remote** gets a server-render entry, built the same way with a second rspack build, and two views:
  - `summary` (JavaScript `never`): the "Toolbox / Skills" heading and introduction, each skill category with its most-used skills as plain chips showing proficiency, and an "Explore skills" link to `/skills`.
  - `page` (JavaScript `visible`): the heading and introduction, then the radar, skill chips and table. The canvas chart is empty until the React remote takes over.
- **Section labels move into the remotes.** Each view renders its own eyebrow, heading (`h2` on the home page, `h1` on its page) and introduction, as the patents remote does.
- **Shared elements before `ui.js` loads.** The timeline's page view renders `bf-card` elements on the server. Until `ui.js` defines them, the remote's stylesheet gives undefined cards a card-like box so the server markup is readable and doesn't jump when they upgrade.
- **The shell stops rendering both sections.** `timeline` and `skills` join `REMOTE_RENDERED`. The home page and `/timeline` and `/skills` get empty slots filled by the Worker. `timelineList`, `skillsList` and the shell headings around those slots are deleted.
- **Local and e2e:** the compose server already renders any remote with an `ssr/render.mjs`. The e2e checks for no-JS content, takeover, no-script home previews and missing fragments cover timeline and skills too.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `career-showcase`: adds "Timeline preview on the home page" and "Skills preview on the home page". The interactive timeline and the skills radar stay on their own pages, unchanged.
- `discoverability`: "Pre-rendered content pages" covers the Timeline and Skills pages, and the home page scenario names the timeline and skills previews instead of the full role list.
- `remote-rendering`: adds "Shared elements in server-rendered views", so a fragment that uses `bf-*` elements stays readable and stable before `ui.js` defines them.

## Impact

- **Timeline remote:** `apps/remote-timeline`. `src/ssr.ts`, a Vite SSR build (`vite.ssr.config.ts`) writing `ssr/render.mjs` and `styles.css`, a `TimelineSummary.vue` component, a section header in both views, and `mount` choosing the view from `ctx.view`.
- **Skills remote:** `apps/remote-skills`. `src/ssr.tsx` using `react-dom/server`, a second rspack config for a self-contained ESM `ssr/render.mjs` and `styles.css`, a `SkillsSummary.tsx` component, a section header in both views, and `mount` choosing the view.
- **Contract:** `libs/mfe-contract`. `REMOTE_RENDERED` gains `timeline` and `skills`. No type changes.
- **Shell:** `libs/page-templates` deletes `timelineList` and `skillsList` and renders empty `data-view` slots for both remotes on `/`, `/timeline` and `/skills`. `tools/prerender` snapshots and the `bf-slots` meta change. Page metadata stays in `tools/prerender`.
- **Release, Worker and compose server:** no code changes expected. They already handle any remote with a stored server-render entry. Publishing timeline or skills now renders fragments, and the smoke check now covers their page slots.
- **Release order:** publish the two remotes with their server-render entries before the shell that empties their slots, as the patents pilot did. A shell released first would show client-mounted sections with no pre-rendered content until the remotes' fragments exist.
- **Budgets:** the home page loads no timeline or skills JavaScript, which lowers its script weight. The e2e budget tests check the remotes' stylesheet sizes.
