# Proposal

Jira: TODOS-64 (story under TODOS-6). Owning remote: **patents**. Follow-ups: TODOS-65 (timeline, skills), TODOS-66 (achievements), TODOS-67 (remove the shell's section renderers). Supersedes TODOS-61.

## Why

Every remote's crawlable HTML is still written by the shell: `libs/page-templates` keeps a string-template copy of each section, and `tools/prerender` bakes it into the shell build. So a remote team can't change its own markup without a shell change and redeploy. Both copies of the markup drift apart, and a content release never refreshes the pre-rendered pages. The site exists to show independently released remotes, so their pre-rendered HTML should come from the remotes. Rendering it per remote also lets a view that needs no interaction ship no JavaScript at all.

## What Changes

- The remote contract gains **views**: `summary` (the remote's preview on the home page) and `page` (its own route). Each remote also ships a **server-render entry**, built from the same components as its client mount. It renders a view against a content bundle into an HTML fragment wrapped in a declarative shadow root.
- Each view declares **when it needs JavaScript**: `never`, `visible` (mount when the slot scrolls into view), or `load`. For patents, `summary` is `never` and `page` is `visible`.
- **Releases render fragments.** Publishing a remote renders its views against the live content. Before any manifest swap (promote, content promote, rollback), the release tool makes sure a fragment exists for every live remote view under the next manifest's content. It renders any missing fragment from that remote version's stored server-render entry. If rendering fails, the swap is refused. A content release therefore re-renders every live remote.
- **The Worker streams fragments into the page.** For a page request, the edge Worker reads the live manifest (with any signed preview applied) and fills each of the shell's empty remote slots with the matching fragment. It also preloads that remote's stylesheet. The shell only decides which slots appear on a route and in what order.
- **Client contract is replace, not hydrate.** When a view needs JavaScript, the shell mounts the remote fresh inside the fragment's existing shadow root and swaps out the server markup in one frame, as it swaps the static fallback today. Hydration is left as a capability a remote may declare later.
- **Client-side navigation fetches fragments** from a same-origin, immutable fragment URL. A `never` view therefore stays JavaScript-free after in-app navigation too.
- **A missing fragment is visible, not fatal.** The Worker leaves the slot empty and logs the miss. The shell then mounts that remote client-side whatever its JavaScript policy is.
- **Patents pilot:** the patents remote provides both views. The home page gains a Patents preview section, rendered by the remote with no remote JavaScript. The shell stops rendering patents markup: `libs/page-templates/src/patents.ts` and the shell's patents fallback are removed. The other remotes keep their shell-rendered fallbacks until TODOS-65 and 66.

## Capabilities

### New Capabilities
- `remote-rendering`: how remotes render their own views to HTML fragments, when fragments are produced and kept in step with content, how they are delivered into pages, and when a view loads JavaScript.

### Modified Capabilities
- `microfrontend-composition`: "Content sections are remotes": the pre-rendered markup of a remote-rendered section now comes from the remote, not the shell. "Uniform mount contract": the mount context names the view being mounted. "Remote failure isolation": covers a slot with no fragment.
- `remote-deployment`: "Manifest-controlled promotion": a manifest swap requires fragments for every live remote view. "Rollback": rolling back renders any fragments the older version lacks for current content.
- `career-showcase`: adds a Patents preview on the home page.
- `discoverability`: "Pre-rendered content pages" now covers the home page's Patents preview, and pre-rendered HTML follows content releases without a shell rebuild.

## Impact

- **Contract:** `libs/mfe-contract`. View names, per-view JavaScript policy, the server-render entry type, the fragment key and URL scheme, and `view` in the mount context.
- **Patents remote:** `apps/remote-patents`. A server-render entry and SSR build, a summary view, a standalone hashed CSS file for the declarative shadow root, and `mount` handling both views.
- **Release tool:** `tools/release`. Publishing stores the server-render entry, renders fragments on publish, and checks that fragments are complete before every swap.
- **Worker:** `apps/edge`. HTMLRewriter slot filling, a stylesheet preload, a fragment route, page cache headers that follow the manifest, and miss logging.
- **Shell:** `apps/shell`. It adopts the fragment's shadow root, honours the JavaScript policy, and fetches fragments on in-app navigation. `libs/page-templates` and `tools/prerender` emit empty patents slots, and a home Patents slot is added.
- **Local and e2e:** `apps/e2e/src/compose-server.ts` renders and injects fragments locally, and the smoke check covers the patents summary.
- **Specs:** `remote-deployment`'s "Immutable versioned artifacts" is unchanged. Fragments live in their own keyspace, so they are written after publication without touching a remote's versioned prefix.
