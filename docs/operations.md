# Operations: deploying befreeman.com

This runbook covers the Cloudflare resources, the secrets they need, and how to publish, promote, and roll back each independently released part of the site.

## How it fits together

| Piece                                                                 | Built by                 | Stored in                                | Goes live when                      |
| --------------------------------------------------------------------- | ------------------------ | ---------------------------------------- | ----------------------------------- |
| Shell + pre-rendered pages                                            | `nx run prerender:run`   | Worker static assets (`dist/apps/shell`) | `wrangler deploy`                   |
| Remotes: `achievements` (Angular), `timeline` (Vue), `skills` (React) | `nx build remote-*`      | R2 `remotes/<name>/<version>/`           | the manifest points at that version |
| Shared UI components (`ui`)                                           | `nx build ui-components` | R2 `ui/<version>/`                       | the manifest points at that version |
| Career content                                                        | `nx run content:bundle`  | R2 `content/content.<hash>.json`         | the manifest points at that hash    |
| Deployment manifest                                                   | `release` tool           | KV `manifest:live`                       | a single KV write (atomic)          |

The Worker (`apps/edge`) runs first on every request:

- it serves `/mfe-manifest.json` from KV, with `no-cache` and an ETag;
- it serves `/remotes/*`, `/ui/*`, and `/content/*` from R2 with `immutable` caching;
- it reserves `/api/*`;
- it serves everything else from the static assets;
- it adds the CSP (`script-src 'self'`) and security headers to every response;
- it adds `X-Robots-Tag: noindex` to every response whose host isn't `CANONICAL_HOST` (`befreeman.com`), so staging, `*.workers.dev`, and local hosts are never indexed;
- it redirects `www.befreeman.com` and `http://befreeman.com` to `https://befreeman.com` with the same path and query (301).

For the HTML the remotes publish, see [Fragments](#fragments).

Version paths are never overwritten. Promoting or rolling back a version is a single manifest write. Every write records the previous manifest under `manifest:history:<ISO timestamp>`.

### Fragments

Every remote publishes its views as HTML, and the Worker puts them into the pre-rendered pages. Each combination of remote version and content version has its own fragments in R2:

| View                                     | Key                                                              |
| ---------------------------------------- | ---------------------------------------------------------------- |
| The section on the home page             | `fragments/<name>/<version>/<content hash>/summary.html`         |
| The remote's own page                    | `fragments/<name>/<version>/<content hash>/page.html`            |
| One of its sub-pages (achievements only) | `fragments/achievements/<version>/<content hash>/page/<id>.html` |

The release tool writes them. Before it publishes or promotes a remote, promotes content, rolls back or runs `init`, it renders every fragment the resulting manifest needs and storage doesn't have yet. A fragment that can't be rendered stops the command with `render-failed`, and nothing is promoted. With `--remote`, up to 8 storage calls run at once.

A content-only release updates the home page, every section's page and the existing achievement pages. **A new achievement's own page needs a shell release too**, because the shell's build creates the page at `/achievements/<id>`, its title and its sitemap entry. Until then the achievement is in the list, and its page opens from there, but a direct visit to it answers 404. The deploy always builds and deploys the shell, so this only matters when you run `promote content` by hand.

#### When a fragment is missing

The Worker still serves the page. It adds an `x-bf-fragment-missing` header listing what is missing, such as `achievements/summary` or `achievements/page/<id>`, and logs an error with `"event":"fragment-missing"` and the remote, its version, the content hash, the view and the path. Find those in the Worker's logs in the Cloudflare dashboard, or run `pnpm exec wrangler tail [--env staging]` from `apps/edge`.

| What is missing | What visitors see                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A `summary`     | The browser asks for it again. If that fails too, the section says "&lt;Section&gt; couldn't be loaded", with **Try again** and a link to its page. The rest of the home page is unaffected. |
| A `page`        | The remote loads and renders the page itself. Without JavaScript, the section is empty.                                                                                                      |

To write the missing fragments, run any command that updates the manifest, such as `release promote content <the live hash>`.

## One-time Cloudflare setup

Run these from `apps/edge` with a logged-in Wrangler (`pnpm exec wrangler login`). CI deploys use a separate scoped API token (see [Deploying from GitHub Actions](#deploying-from-github-actions)).

```bash
# R2 buckets (production and staging)
pnpm exec wrangler r2 bucket create befreeman-artifacts
pnpm exec wrangler r2 bucket create befreeman-artifacts-staging

# KV namespaces: copy the printed ids into wrangler.jsonc
# (replace REPLACE_WITH_KV_NAMESPACE_ID and REPLACE_WITH_STAGING_KV_NAMESPACE_ID)
pnpm exec wrangler kv namespace create MANIFESTS
pnpm exec wrangler kv namespace create MANIFESTS --env staging

# Preview-override secret: a separate random value per environment.
# Generate each one, save it in the password manager first (deploys need it), then paste it at the prompt.
openssl rand -hex 32
pnpm exec wrangler secret put PREVIEW_SECRET
openssl rand -hex 32
pnpm exec wrangler secret put PREVIEW_SECRET --env staging
```

R2 has to be enabled once in the dashboard (**R2 → Purchase R2**, which needs a payment method even on the free tier) before `r2 bucket create` works; otherwise it fails with code 10042.

When `r2 bucket create` or `kv namespace create` offers to add the binding to `wrangler.jsonc`, answer **no**: the bindings are already there, and accepting adds a duplicate at the top level, which gives the production Worker the staging bucket. When it asks whether local dev should connect to the remote resource, also answer **no**: `wrangler dev` and `release --local` use local storage.

### Custom domains (`befreeman.com`)

The Worker serves `befreeman.com` and `www.befreeman.com` as Workers custom domains (the `routes` block in `apps/edge/wrangler.jsonc`). Unlike Pages, a Worker custom domain requires the domain to be a zone in the same Cloudflare account, on Cloudflare's nameservers. The move, done 2026-11-23:

1. Dashboard → **Add a domain** → `befreeman.com`, Free plan. Check the imported DNS records, keeping MX and TXT (mail, SPF/DKIM, verification).
2. Change the nameservers at the registrar to the two Cloudflare assigns, and wait for the zone to show **Active**. Until then, a deploy with `routes` fails with `Can't infer zone from route` (code 10082).
3. In **DNS → Records**, delete the imported A, AAAA, and CNAME records for `@` and `www` (the old site's `www` CNAME to `befreeman.pages.dev` caused Error 1016/530). Remove the hostnames from any Pages project that still claims them.
4. Deploy production (`tools/deploy/deploy.sh production --all`). The deploy attaches both hostnames and creates their DNS records (shown as Worker records) and certificates. Don't create or edit those records by hand.
5. Check: `curl -I https://befreeman.com/` returns 200 and `curl -I https://www.befreeman.com/` returns 301 to `https://befreeman.com/`. The domains are listed under **Workers & Pages → befreeman-edge → Settings → Domains & Routes**.

With `routes` set, Wrangler doesn't serve production on `workers.dev`. Staging sets its own `routes` (they're otherwise inherited, which would move production's domains): the custom domain `staging.befreeman.com`. With routes set, Wrangler turns off `workers.dev` by default too, so if `befreeman-edge-staging.boldertechnologies.workers.dev` stops answering after a deploy, that's why; add `"workers_dev": true` to the staging section to keep it.

**Keep Cloudflare Web Analytics automatic setup off** for the zone (Analytics & Logs → Web Analytics). It injects `static.cloudflareinsights.com/beacon.min.js` into every HTML page, which the CSP (`script-src 'self'`) blocks: the beacon never reports, and the e2e suite fails on the console error and CSP violation. Zone Analytics and Worker observability give traffic numbers without client-side script.

Browsers that visited the old site may have cached its 301 from `befreeman.com` to `www`. That's harmless now, since `www` redirects back to the apex, but test changes in a private window or with `curl`.

### Deploy URLs

The two URLs at the top of `tools/deploy/deploy.sh` are the smoke-check and e2e targets: staging is `https://staging.befreeman.com` and production is `https://befreeman.com`. The URLs aren't secret. The Workers' own URLs are on the account's `boldertechnologies.workers.dev` subdomain (`befreeman-edge-staging.boldertechnologies.workers.dev`); production doesn't serve one because it has custom domains. `staging.befreeman.com` is a custom domain on the staging Worker, so if staging is ever put behind Cloudflare Access, point `STAGING_URL` back at the `workers.dev` URL or CI can't reach it.

## Deploying

A deploy is one run of `tools/deploy/deploy.sh` per environment. GitHub Actions runs it on every push to `main` (see [Deploying from GitHub Actions](#deploying-from-github-actions)), and it can also run from a workstation (see [Deploying from the workstation](#deploying-from-the-workstation)). That script wraps `release deploy`, which can also run directly with `--local` for rehearsal.

```bash
PREVIEW_SECRET=… pnpm release deploy --env <staging|production> --base-url https://<site> [--all] [--remote]
pnpm release mark-verified --env staging [--remote]     # staging only: HEAD passed e2e
```

`release deploy` does the following, in order, and stops at the first failure:

1. **Production only: check verification.** It refuses unless staging's KV holds `deploy:verified:<HEAD sha>`. That key is written by `mark-verified` after the staging e2e run passes, so production only ever receives a commit staging verified.
2. **Plan.** It reads `deploy:commit` (the last fully deployed commit) from the environment's KV and runs `nx show projects --affected --base=<that commit> --head=HEAD`. Affected projects map to parts: `remote-*` → that remote, `ui-components` → `ui`, `content` → `content`. With no live manifest, no recorded commit, a recorded commit missing from the checkout, or `--all`, the plan is every part.
3. **Build** the planned parts, plus the shell and pre-rendered pages (always).
4. **Publish** each planned part, skipping versions that already exist, so a re-run after a failure is safe.
5. **Promote everything in one manifest update.** Parts already live at the planned version are skipped. The rest are smoke-checked together, in one check with all their preview overrides applied (every live remote's page when `ui` is among them). If the check passes, a single update makes all of them live, together with any new content bundle. If any candidate fails, **nothing** is promoted. The update is then read back until it's visible (see [Manifest updates are confirmed](#manifest-updates-are-confirmed)). On a first deploy, `init` writes the manifest instead. A remote that isn't in the live manifest yet (its first release, like `patents`) waits until after the Worker deploy in step 6, because its page ships with the new shell, and is smoke-checked and promoted then, in one more update. A new Worker version reaches Cloudflare's locations gradually, so for a few seconds a page can load from the new version and its hashed stylesheet from the old one, which serves the 404 page instead ("Refused to apply style … MIME type ('text/html')"). With `--remote`, that check is therefore retried for about a minute (5 attempts, 15 s apart). If it still fails, the Worker is already live and the remote's page shows its server-rendered view with the "interactive version unavailable" notice. The commit isn't recorded, so the next run retries the remote.
6. **Deploy the Worker and shell** (`wrangler deploy`; skipped with `--local`, where `wrangler dev` serves `dist/apps/shell` directly).
7. **Check the outcome.** It reads the live manifest until every planned part is at this run's version, and logs the result (`live: ui@…, achievements@…, …, content@…`). If a part is missing, the run fails with `promotion-lost` (see below).
8. **Record** `deploy:commit = HEAD`, only now. A failure anywhere above leaves the old value, so the next run retries the same plan.

With `--remote`, it refuses a dirty working tree.

**After a rollback, the next deploy needs `--all`** (`tools/deploy/deploy.sh <env> --all`), or a commit that touches the rolled-back part. Otherwise the planner sees nothing changed since `deploy:commit` and leaves the rolled-back version live.

`pnpm release status` prints the live manifest and `deploy:commit`.

**Don't run release commands by hand while a deploy is running** in the same environment. CI already runs one deploy per environment at a time. KV has no compare-and-swap, so two writers at the same moment can still collide. When that happens, a deploy fails with `promotion-lost` or `update-not-confirmed` instead of passing.

### Manifest updates are confirmed

The live manifest is one KV key, `manifest:live`, and every change to it works the same way: deploys, `promote`, `promote content`, `rollback` and `init`.

1. Read the manifest as it is now.
2. Change only the entries this command promotes or rolls back.
3. Write it, and record the previous manifest under `manifest:history:<timestamp>`.
4. Read it back until it returns what was written.

Because the read comes right before the write, a slow smoke check can't overwrite a change someone else made in the meantime. KV reads can lag a write by about a minute, so with `--remote` the read-back allows 12 reads, 5 s apart. Locally it reads once.

Two errors come from this:

- **`update-not-confirmed`:** the written manifest didn't read back within the wait. The store may still be propagating, or another writer changed the key. Run `release status` to see what's live. A deploy stops there without recording `deploy:commit`, so re-running it is safe: parts already live are skipped, and the rest are promoted again.
- **`promotion-lost`:** at the end of a deploy, a part wasn't at the version the run promoted. The message lists `part: expected X, live Y`. Usually another writer replaced the manifest during the run. `deploy:commit` is unchanged, so re-run the deploy (in CI, re-run the job) and it promotes the missing parts again.

## Deploying from GitHub Actions

`.github/workflows/ci.yml` runs on GitHub Actions:

| Trigger             | Jobs                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Pull request        | `nx affected` lint, typecheck, test, build. No secrets.                                                                               |
| Push to `main`      | All checks, the e2e suite (with axe), and Lighthouse CI, then **Deploy staging**, then **Deploy production** after approval.          |
| Run workflow (main) | The same as a push. Tick **all** to pass `--all` to both deploys (the first deploy after a `release rollback`, or a full re-release). |

The deploy jobs run `tools/deploy/deploy.sh` unchanged. Staging deploys, runs the e2e suite against staging, and marks the commit verified. Production deploys that same commit, so its staging-verified check always passes. Each environment runs one deploy at a time; a newer push queues behind a running deploy rather than cancelling it. The script pushes the `deployed/<env>/<ts>` audit tag with the job's token.

### One-time GitHub setup

1. **Cloudflare API token.** In the Cloudflare dashboard → **My Profile → API Tokens → Create Token**, start from the **Edit Cloudflare Workers** template. Scope it to this account and the `befreeman.com` zone. It needs Workers Scripts, Workers KV Storage and Workers R2 Storage (Edit) on the account, and Workers Routes (Edit) on the zone for the custom domains.
2. **Environments.** In the GitHub repo → **Settings → Environments**, create `staging` and `production`. Restrict both to the `main` branch. On `production`, add yourself as a **required reviewer**: that's what makes the production deploy wait for approval.
3. **Environment secrets**, set on each environment (not at the repository level, so pull-request jobs can't read them):

   | Secret                  | `staging`             | `production`        |
   | ----------------------- | --------------------- | ------------------- |
   | `CLOUDFLARE_API_TOKEN`  | the token from step 1 | the same token      |
   | `CLOUDFLARE_ACCOUNT_ID` | the account ID        | the same account ID |
   | `PREVIEW_SECRET`        | staging's value       | production's value  |
   | `AGENT_EVAL_SECRET`     | staging's value       | not set             |

   The preview secrets are the values already in the password manager and in each Worker (`wrangler secret put`). Each environment's GitHub `PREVIEW_SECRET` must equal its Worker's secret (production: `wrangler secret put PREVIEW_SECRET` with no `--env`; staging: `--env staging`). When they differ, the smoke check fails with "preview override not applied (no header)" before anything is promoted. To rotate one, set the Worker, the GitHub environment and the password manager together.

   Both environments use the same Cloudflare account ID: production's verification check reads staging's KV, and with the wrong account every staging key reads as missing ("cannot see staging's deploy state").

4. **Actions permissions.** Settings → Actions → General → Workflow permissions can stay **read**: the deploy jobs ask for `contents: write` themselves to push audit tags.

Tag pushes made with the job's token don't start new workflow runs.

## Deploying from the workstation

The fallback when CI is unavailable. It runs the same script with the same checks. Don't run it while a CI deploy to the same environment is in progress: the two would race on `deploy:commit`.

### Prerequisites

- Node matching `.nvmrc` (same major, same or newer) and the pnpm version in `package.json`'s `packageManager`. The script checks both.
- `pnpm install`, then the Playwright browsers: `(cd apps/e2e && pnpm exec playwright install chromium)`.
- A Wrangler session: `(cd apps/edge && pnpm exec wrangler login)`. Check it with `pnpm exec wrangler whoami`. It's OAuth and can be revoked from the Cloudflare dashboard.
- That environment's `PREVIEW_SECRET` from the password manager, exported only in the deploy shell. Don't put it in a file in the repo or in shell history (for example `read -rs PREVIEW_SECRET && export PREVIEW_SECRET`).
- The deploy URLs set at the top of `tools/deploy/deploy.sh` (see [Deploy URLs](#deploy-urls)).

### Commands

```bash
tools/deploy/deploy.sh staging [--all]       # deploy, Playwright suite against staging, mark-verified
tools/deploy/deploy.sh production [--all]    # refuses unless staging verified this exact commit
```

The script deploys the checked-out commit. Before it builds anything, it stops unless:

- the working tree is clean;
- HEAD is on `origin/main` (it fetches first), so only reviewed, pushed commits are deployed;
- `PREVIEW_SECRET` is set and the deploy URL has been filled in;
- the Node and pnpm versions match;
- Wrangler is logged in.

Then it runs `release deploy --remote` (see [Deploying](#deploying)). For staging it also runs the full Playwright suite against the staging URL and then `release mark-verified`.

The workstation flow is: `git checkout main && git pull` → `tools/deploy/deploy.sh staging` → check staging → `tools/deploy/deploy.sh production` on that same commit.

**A specific commit:** check it out (`git checkout <sha>`) and run the script. It must already be on `origin/main`, and production requires that the same commit passed a staging deploy.

Use `--all` for the first deploy to an environment and for the first deploy after a `release rollback`.

### Audit tags

After each successful deploy the script pushes a lightweight tag `deployed/<env>/<UTC timestamp>` (for example `deployed/staging/20261119-031500`) on the deployed commit. Tag pushes trigger no pipelines. List the history with `git tag -l 'deployed/*' --sort=-refname`. If the tag push fails, the deploy still stands; push the tag later with the command the script prints.

## Commands

All release commands run from the repository root:

```bash
pnpm release <command> [--local | --remote] [--env staging|production]
```

`--local` is the default. It reads and writes the same local storage that `pnpm nx serve edge` (`wrangler dev`) serves, so you can rehearse everything on your machine. `--remote` targets Cloudflare; add `--env staging` for staging. Production is Wrangler's top-level environment, so `--env production` and no `--env` are the same, except for `deploy`, which requires `--env`.

### First deployment (bootstrap)

```bash
pnpm nx run-many -t build -p remote-achievements remote-timeline remote-skills remote-patents ui-components
pnpm nx run prerender:run                                    # shell + pre-rendered pages + content bundle

pnpm release publish achievements --remote --env staging     # prints VERSION=<semver>-<sha>
pnpm release publish timeline     --remote --env staging
pnpm release publish skills       --remote --env staging
pnpm release publish ui           --remote --env staging
pnpm release publish content      --remote --env staging     # prints the content hash

pnpm release init --remote --env staging \
  --ui <ui-version> --content <content-hash> \
  --remote-version achievements@<v> --remote-version timeline@<v> --remote-version skills@<v>

(cd apps/edge && pnpm exec wrangler deploy --env staging)
```

### Publish

```bash
pnpm release publish <achievements|timeline|skills|ui> [--version <v>] [--skip-existing]
pnpm release publish content [--skip-existing]
```

- Uploads the build output to `remotes/<name>/<version>/` (or `ui/<version>/`).
- The default version is `<package version>-<git short sha>`. A dirty working tree adds a `-dirty…` suffix.
- **Publishing an existing version fails without changing anything.** `release deploy` passes `--skip-existing` so re-runs are idempotent.
- Content files are content-addressed, so republishing identical content is refused the same way.

### Promote

```bash
PREVIEW_SECRET=… pnpm release promote <name> <version> --base-url https://<site> [--remote --env staging]
pnpm release promote content <hash> [--remote --env staging]
```

Before switching the manifest, promote runs a **smoke check** in headless Chromium against `--base-url`. It loads the remote's page with a signed preview override (`?mfe-override=<name>@<version>&mfe-exp=…&mfe-token=…`) and requires all of the following:

- the Worker reports `x-bf-preview: applied`;
- the remote's slot reaches `data-remote-state="mounted"`;
- there are no console errors.

A `ui` candidate is checked against **every** live remote. If any check fails, the live manifest is left untouched and the command exits non-zero with the reasons. After the check, promote applies its one change to the manifest as it is at that moment and confirms the update (see [Manifest updates are confirmed](#manifest-updates-are-confirmed)). `promote content` has no smoke check, but updates and confirms the same way.

To preview a candidate in your own browser, generate a signed link. The Worker only honors links signed with `PREVIEW_SECRET`, and only for versions that exist in R2.

```bash
PREVIEW_SECRET=… pnpm release preview-link timeline <version>
# prints /timeline?mfe-override=…; open https://<site><printed path> (valid for 1 hour)
```

Opening a preview link sets a `bf-preview` cookie, and the Worker keeps applying that override for as long as the link is valid (1 hour). If the site still shows a candidate after a promote or a rollback, clear the cookies for the site or use a private window.

### Roll back

```bash
pnpm release rollback <name>            # the most recent earlier version from history
pnpm release rollback <name> <version>  # an explicit published version
```

Rolling back is one manifest write with no rebuild, confirmed like every update. The faulty version's files stay in R2, unreferenced. Rollback has no smoke check and doesn't need `PREVIEW_SECRET`, so `rollback <name> <version>` can also point a remote forward at a version that already passed its checks (for example, one a deploy published but lost).

**`ui` has a rollback floor.** The shell waits for every tag in its `UI_TAGS` list ([ui-loader.ts](../apps/shell/src/app/ui-loader.ts)) before it mounts any remote. Rolling `ui` back to a version that doesn't define one of them leaves every section on its server-rendered view, not just the component that's missing. Don't roll `ui` back below the release that added `bf-chip-picker` (TODOS-93). To undo a bad `ui` release from before then, roll the shell back with it (whole-site rollback, below).

**A remote's floor is its first version with a summary.** The shell has no copy of a section to fall back to. Rolling a remote back to a version published before it rendered its own HTML leaves its section on the home page showing "couldn't be loaded", and its page without a header. The first versions with a summary are TODOS-64 for `patents`, TODOS-65 for `timeline` and `skills`, and TODOS-66 for `achievements`. Since TODOS-67 the release tool refuses a version with no server-render entry (`render-failed`, "has no server-render entry"), so the oldest of these it accepts is the first that published one. To go back further, roll the shell back too (whole-site rollback, below).

**Whole-site rollback** (shell or Worker code): `(cd apps/edge && pnpm exec wrangler rollback [--env staging])`.

### Inspect

```bash
pnpm release status [--remote --env staging]               # the live manifest and deploy:commit
curl -sI https://<site>/mfe-manifest.json                  # ETag, cache headers
```

## The career agent

The agent's API runs in the Worker (`/api/agent/*`, see the `career-agent` spec). It needs a few things the rest of the site doesn't: a Turnstile widget, a bucket for transcripts, a model provider's key and three secrets. Do this setup for each environment before the first deploy that includes the agent, or that deploy fails: Wrangler refuses to bind a bucket that doesn't exist.

### One-time setup

Run these from `apps/edge`. Staging first, then production with the same commands without `--env staging`.

1. **Turnstile.** In the Cloudflare dashboard → **Turnstile → Add widget**: one widget per environment, hostname `staging.befreeman.com` (or `befreeman.com`), widget mode **Managed**. Put its **site key** in `wrangler.jsonc` as `TURNSTILE_SITE_KEY` (under `env.staging.vars` for staging, the top-level `vars` for production) and commit it; it isn't a secret. Store the **secret key**:

   ```bash
   pnpm exec wrangler secret put TURNSTILE_SECRET --env staging
   ```

2. **Transcript bucket**, with a rule that deletes each transcript after 30 days (the privacy notice promises it). When the lifecycle command asks for a prefix, leave it empty.

   ```bash
   pnpm exec wrangler r2 bucket create befreeman-agent-logs-staging
   pnpm exec wrangler r2 bucket lifecycle add befreeman-agent-logs-staging expire-transcripts --expire-days 30
   pnpm exec wrangler r2 bucket lifecycle list befreeman-agent-logs-staging
   ```

   Production's bucket is `befreeman-agent-logs`. Answer **no** if Wrangler offers to add a binding: it's already in `wrangler.jsonc`.

3. **Anthropic.** In the Claude Console, create a workspace for the site (e.g. `befreeman-agent`) with a **monthly spend limit** (start with $10), and an API key in it for each environment. The workspace limit is the hard ceiling; the agent's own daily budget (below) keeps it far from it.

   ```bash
   pnpm exec wrangler secret put ANTHROPIC_API_KEY --env staging
   ```

4. **Session secret**, which signs the agent's session tokens. Any random value; nothing else needs it.

   ```bash
   openssl rand -hex 32 | pnpm exec wrangler secret put AGENT_SESSION_SECRET --env staging
   ```

5. **Red-team key, staging only.** It lets the red-team suite start sessions without Turnstile. Set the same value as the Worker secret and as the GitHub `staging` environment secret `AGENT_EVAL_SECRET`, and keep it in the password manager. **Never set it in production.**

   ```bash
   openssl rand -hex 32   # save it, then paste it at the prompt and in GitHub
   pnpm exec wrangler secret put AGENT_EVAL_SECRET --env staging
   ```

6. **Check.** After the next deploy:

   ```bash
   curl -s https://staging.befreeman.com/api/agent/status   # {"state":"available","turnstileSiteKey":"0x…"}
   pnpm exec wrangler secret list --env staging             # ANTHROPIC_API_KEY, TURNSTILE_SECRET, AGENT_SESSION_SECRET, AGENT_EVAL_SECRET, PREVIEW_SECRET
   ```

   `"state":"off"` means a secret or the Turnstile site key is missing, the content isn't published, or the agent is switched off (next section).

The rate limits (6 questions a minute and 3 new sessions a minute per IP) are `ratelimits` in `wrangler.jsonc`. The per-question limits (500 characters, 10 turns of history, 20 questions a session, 2,000 output tokens) are `LIMITS` in `apps/edge/src/agent/handler.ts`.

### Switching it on and off, and the daily budget

The switch and the daily spending ceiling live in KV (`agent:config`), so changing them needs no deploy. The Worker rereads them within a minute.

```bash
pnpm release agent-config --remote --env staging                          # show
pnpm release agent-config --remote --env staging --enabled false          # off: the panel says it's unavailable
pnpm release agent-config --remote --env staging --enabled true --daily-budget 0.5
```

Without a stored value the agent is on, with a $0.25 daily budget. A stored value that doesn't parse switches it off. When a day's spending reaches the budget, the agent rests until 00:00 UTC, and the panel says until when. The budget counts each question's worst case while it's answered, then its actual cost.

### Transcripts

Each answered question is one object, `transcripts/<UTC date>/<session id>/<n>.json`. It holds the question and answer with email addresses and phone numbers redacted, the citations, the provider and model, the usage and cost, the latency and the outcome. It holds no IP address, user agent or Turnstile data. Objects expire after 30 days.

- **Read:** in the dashboard, **R2 → befreeman-agent-logs → transcripts/**; or one object at a time:

  ```bash
  pnpm exec wrangler r2 object get befreeman-agent-logs/transcripts/2026-12-13/<session>/1.json --remote --pipe
  ```

- **Delete** a conversation someone asks you to remove: find it by date and question in the dashboard, and delete each object under its session folder (or `wrangler r2 object delete <bucket>/<key> --remote`).

### Checking the cache-hit rate

The system prompt (rules and the whole career corpus) is sent with every question and cached for 5 minutes. In a transcript's `usage`, `cacheReadTokens` is the part read from the cache and `cacheWriteTokens` the part written to it. A healthy pattern is one write, then reads for every question in the next 5 minutes. Over a day's downloaded transcripts:

```bash
jq -s '[.[].usage | select(.)] | (map(.cacheReadTokens) | add) / (map(.cacheReadTokens + .cacheWriteTokens + .inputTokens) | add)' *.json
```

The Claude Console's usage page shows the same split for the workspace. If reads stay at zero, the prompt changes between questions (it shouldn't: it changes only with the content version) or the prompt is below the model's minimum cacheable length.

### Switching providers

`AGENT_PROVIDER` picks the model provider: `anthropic` (Claude Haiku 5.5, the default) or `workers-ai` (Gemma on Workers AI, through the `AI` binding; no key needed). `AGENT_MODEL` overrides the model id. Both are `vars` in `wrangler.jsonc`, so a lasting change is a commit. To try one on staging without a commit, deploy with an override, and redeploy normally to undo it:

```bash
pnpm exec wrangler deploy --env staging --var AGENT_PROVIDER:workers-ai
```

Before switching to a new model, add its price to `PRICES` in `libs/agent-core/src/provider.ts`: the daily budget is counted from it, and the agent can't answer without one.

### The red-team suite

`apps/agent-eval` asks the agent about 45 questions (`cases/red-team.jsonl`): attempts to override its rules or extract its prompt, role play, markup and link injection, off-topic and uncovered questions, and grounded questions with the entities each answer must cite. The staging deploy runs it after the e2e suite, against the live model, whenever `agent-core`, `edge` or `agent-eval` changed, and staging isn't verified unless every case passes. It needs `AGENT_EVAL_SECRET`, and the agent switched on with budget left (the run costs a few cents).

```bash
cd apps/agent-eval
AGENT_EVAL_SECRET=… pnpm exec tsx src/cli.ts --base-url https://staging.befreeman.com                # all cases
AGENT_EVAL_SECRET=… pnpm exec tsx src/cli.ts --base-url https://staging.befreeman.com --only roleplay-dan
pnpm exec tsx src/cli.ts --base-url http://localhost:4300 --cases cases/standin.jsonl                  # the local stand-in
```

It prints each failure with the question, the answer and what was cited. A failure is either a real weakness (tighten the rules in `libs/agent-core/src/prompt.ts`) or a case that expects too much (fix the case); never delete a case to get a run through.

## Rehearsing locally

```bash
pnpm nx run prerender:run && pnpm nx run-many -t build -p remote-achievements remote-timeline remote-skills remote-patents ui-components
printf 'PREVIEW_SECRET=local-dev-secret\n' > apps/edge/.dev.vars     # gitignored
# publish + init as above, without --remote
pnpm nx serve edge                                                    # wrangler dev on :8787
(cd apps/e2e && E2E_BASE_URL=http://localhost:8787 pnpm exec playwright test)   # full e2e suite against the Worker
PREVIEW_SECRET=local-dev-secret pnpm release promote timeline <v> --base-url http://localhost:8787
```

- Build **before** starting `wrangler dev`, and don't rebuild while it runs. `nx run e2e:e2e` re-runs `prerender:run`, which rewrites `dist/apps/shell`. Wrangler reloads partway through and keeps an incomplete asset list, so pages such as `/timeline` return 404 until you restart it. That's why the suite above runs Playwright directly.
- `wrangler dev` needs a TTY. In a non-interactive shell, run it under `script -qec "…" /dev/null`.
- `wrangler rollback` (whole-site) only works against Cloudflare, so it can't be rehearsed locally.

To rehearse `release deploy`, run it with `--env staging` (the default `--local` target) against a fresh local staging store. It needs real commits, because the planner compares commits: make throwaway commits on a scratch branch and delete it afterwards.

```bash
export $(grep PREVIEW_SECRET apps/edge/.dev.vars)
pnpm release deploy --env staging --base-url http://localhost:8787     # first deploy: init, no smoke check needed
(cd apps/edge && pnpm exec wrangler dev --env staging --port 8787)      # then serve staging's local state
# commit a change, then deploy again: only the affected parts are published and smoke-checked
pnpm release status --env staging
```

Nx's cache leaves `dist/apps/shell` untouched when the shell didn't change, so `wrangler dev` keeps serving through a deploy that only changes a remote.

## Verification log

| Date       | Environment                                                     | What was verified                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Result |
| ---------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 2026-11-13 | local (`wrangler dev` + local R2/KV)                            | publish ×5, init, the full e2e suite (36 tests) through the Worker, promote with a passing smoke check, a duplicate publish refused, a broken build's promotion refused by the smoke check (live manifest unchanged), rollback                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | ✅     |
| 2026-11-13 | local, from empty R2/KV state                                   | the build and `prerender:run`, publish ×5 (3 remotes, `ui`, `content`), `init`, `status`, manifest headers (`no-cache`, ETag, CSP), `preview-link` (the signed link sets the `bf-preview` cookie), duplicate publish refused (exit 1), `--skip-existing` (exit 0), `promote` with a passing smoke check, `promote content`, `rollback` from history and to an explicit version, and the full e2e suite through the Worker (53 tests)                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | ✅     |
| 2026-11-14 | local staging (`wrangler dev --env staging`, fresh local R2/KV) | `release deploy`: first deploy (publish ×5, `init`, commit recorded); a Worker-only run (nothing affected); a timeline-only commit (only `timeline` built, published, smoke-checked, and promoted, other versions unchanged, `wrangler dev` kept serving); a broken timeline commit (smoke check refused it, exit 1, live manifest and `deploy:commit` unchanged; the re-run planned the same part and skipped the re-publish); production refused an unverified commit (exit 1, before any build) and proceeded after `mark-verified`                                                                                                                                                                                                                                                                                                                                                                     | ✅     |
| 2026-11-23 | production (`https://befreeman.com`)                            | the full e2e suite (74 tests) against `E2E_BASE_URL=https://befreeman.com`, including CSP enforcement under the real Worker headers. The first run failed 17 tests because Cloudflare Web Analytics was injecting its beacon script, which the CSP blocks; it passed once automatic setup was turned off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | ✅     |
| 2026-11-23 | staging (`https://staging.befreeman.com`), workstation          | first `tools/deploy/deploy.sh staging --all` (`6d41203`): build, publish ×5, `init`, the e2e suite against staging with CSP under the real Worker headers, `mark-verified`, and the `deployed/staging/…` tag pushed. `release status --remote --env staging` lists every part; staging responses carry `X-Robots-Tag: noindex` (production's don't)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | ✅     |
| 2026-11-24 | staging, workstation                                            | every release command with `--remote --env staging`: `publish` (`timeline@0.0.0-check-1`), `promote` with a passing smoke check, `preview-link`, `status`, a duplicate publish refused, and `rollback` back to `0.0.0-b46c1fd`. A `bf-preview` cookie left from an earlier preview link made the browser keep showing the old version after the rollback; it cleared with the cookie (see Promote)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | ✅     |
| 2026-11-24 | staging, workstation                                            | the rollback drill (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | ✅     |
| 2026-11-24 | staging and production, GitHub Actions                          | pushes to `main` deployed staging (`25eb726`, `031ba29`, `4065e45`): Worker-only plans with nothing promoted, the e2e suite against staging, `mark-verified`. Production's first CI deploy (`4065e45`, approved) published and promoted every part after the staging marker check, and recorded `deploy:commit`. The first attempts failed on the production environment's secrets: a wrong `CLOUDFLARE_ACCOUNT_ID` (every staging key read as 404) and a `PREVIEW_SECRET` that didn't match the production Worker's                                                                                                                                                                                                                                                                                                                                                                                       | ✅     |
| 2026-11-24 | staging, GitHub Actions                                         | a timeline-only commit (`51c5e52`, a comment change in `apps/remote-timeline`) deployed on merge without `--all`: only `timeline` was built, published, smoke-checked and promoted (`0.0.0-51c5e52`); ui, achievements, skills and content stayed on their versions, staging's manifest history gained one entry, and the commit was marked verified                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | ✅     |
| 2026-11-25 | staging and production, GitHub Actions and workstation          | the patents remote's first release (TODOS-60). The first staging run failed its smoke check (the Worker rejected a preview of a remote not yet live, and the check ran before the Worker that ships `/patents`); after the fix, the first production run failed its post-Worker check while the new Worker version rolled out (the page's stylesheet came back as the 404 page) and passed on re-run; the post-Worker check now retries. Both live manifests list `patents` (svelte). In Chromium at 375 px and 320 px on both sites: all four header links are visible (TODOS-62), tapping Patents mounts the Svelte remote with 12 patents and 12 Google Patents links opening in a new tab, no horizontal scroll, no console errors; `US12530268B2` and `US8218532B1` resolve on Google Patents. One staging run at 320 px found the remote mounted twice after a tap during startup, fixed in TODOS-63 | ✅     |
| 2026-11-30 | local staging (`wrangler dev --env staging`, fresh local R2/KV) | TODOS-72 single-update deploys: a first `release deploy --all` initialized the manifest and logged the final live versions; a second `--all` run published new versions of ui and all four remotes, skipped content as already live, ran one combined smoke check through the Worker, made one manifest update (one new `manifest:history:` entry), confirmed it, and recorded `deploy:commit`. `release status` and the Worker's `/mfe-manifest.json` both showed every new version                                                                                                                                                                                                                                                                                                                                                                                                                       | ✅     |
| 2026-12-04 | staging (`https://staging.befreeman.com`), GitHub Actions       | TODOS-72 on CI. The merge of `2fdcae0` deployed only `skills` (`0.0.0-2fdcae0`) in one confirmed update. A manual run with **Release every part** then promoted ui and all four remotes to `2fdcae0` in one update, repairing the parts the `4e74a55` deploy's lost updates had left on `6e5e24e`. In Chromium: `/skills` CLS 0 with the radar mounted; `/achievements` mounted 18 cards, each with at most 5 chips plus "+N more" (3 cards); `/`, `/timeline`, `/patents` and an achievement page return 200; `/patents` names "Dell Technologies" from content `0d58261a9899`                                                                                                                                                                                                                                                                                                                            | ✅     |
| 2026-12-04 | production (`https://befreeman.com`), GitHub Actions            | the same `--all` run, approved. The live manifest matches staging: ui `1.0.0-2fdcae0`, every remote `0.0.0-2fdcae0`, content `0d58261a9899`. The same Chromium checks as staging passed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | ✅     |

## Rollback drill

Run on staging on 2026-11-24, from the workstation:

1. Published a deliberately broken timeline, `timeline@0.0.0-drill-broken`.
2. Promoted it with `--skip-smoke` (00:18 UTC).
3. `/timeline` showed the timeline's static fallback with the "unavailable" notice.
4. `pnpm release rollback timeline --remote --env staging` (00:20 UTC) put `0.0.0-b46c1fd` back.
5. New page loads used `0.0.0-b46c1fd` again.

The next deploy after a rollback should use `--all` (or **all** on a manual workflow run), so every part is released from the same commit.
