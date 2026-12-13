# Tasks

## 1. Contract: the `agent` remote, `panel` view, `interaction` policy and `patent` entity

- [x] 1.1 In `libs/mfe-contract`, add `panel` to `VIEW_NAMES`, `interaction` to `JS_POLICIES`, `patent` to `entityTypeSchema`, an optional `activated` flag to the mount context, and `agent` to `REMOTE_REGISTRY` (`bf_agent`, React, `dist/apps/remote-agent`, page `/ask`). Verify: `pnpm nx test mfe-contract` covers the new values, and `isViewName('panel')` and `isJsPolicy('interaction')` are true.
- [x] 1.2 In `libs/page-templates`, give `agent` the `/ask` prefix and add the site-wide `agent:panel` slot to every route's slots, including the not-found page, after `<main>`. Keep `agent` out of `HOME_REMOTES`. Verify: `templates.test.ts` asserts exactly one panel slot on `/`, `/achievements/<id>`, `/skills`, `/ask` and the not-found page.
- [x] 1.3 Make the release tool accept `panel` and `interaction`: a `summary` still has to be `never`, and `interaction` is allowed only on `panel`. Add `agent` to `PROJECT_ARTIFACTS`. Verify: new `release.test.ts` cases refuse a `summary` declared `interaction` and accept an agent build with `panel` and `page` fragments.
- [x] 1.4 Give the patents remote an `entity:focus` handler that highlights and scrolls to the patent. Verify: a `remote-patents` unit test publishes `entity:focus` for a patent and sees its highlight class and `scrollIntoView` call.

## 2. Agent core (`libs/agent-core`)

- [x] 2.1 Create the library with the system prompt builder: the rules, then the corpus chunks in `toCorpus()` order, formatted deterministically. Verify: a test shows that two builds from the same bundle are byte-identical, and that the prompt contains every chunk id.
- [x] 2.2 Write the streaming citation parser: it holds back a possible partial `[[cite:…]]`, sends a citation for each id in the corpus, drops unknown ids, counts rejections, and strips markers from the text. Verify: tests cover markers split across deltas, unknown ids, duplicate entities, and text with `[[` that isn't a marker.
- [x] 2.3 Define the `AgentProvider` interface, the per-model price table, and the `fake` provider (scripted deltas and usage). Verify: tests compute the cost of a usage record for `claude-haiku-5-5` and for the Gemma 4 model from the table.
- [x] 2.4 Write the `anthropic` provider with `@anthropic-ai/sdk`: `claude-haiku-5-5`, effort `low`, `max_tokens` 2000, `cache_control` on the system block, the stream mapped to text and usage, and `refusal` mapped to the standard decline. Verify: tests with a stubbed SDK client check the request shape and the refusal mapping.
- [x] 2.5 Write the `workers-ai` provider for `@cf/google/gemma-4-26b-a4b-it` with the same prompt. Verify: tests with a stubbed `AI` binding check the request and the stream mapping.
- [x] 2.6 Write the redaction of email addresses and phone numbers for transcripts. Verify: tests replace `jane@example.com`, `+1 303 555 0100` and `(303) 555-0100`, and leave version numbers and years untouched.

## 3. Agent API on the Worker

- [ ] 3.1 Route `/api/agent/status`, `/api/agent/session` and `/api/agent/chat`. Allow `POST` only on the last two, and only with a same-origin `Origin` and a JSON body. Keep `GET`/`HEAD` only everywhere else, and keep other `/api/*` paths returning 404. Verify: Worker tests for method, origin and content-type refusals and for the unchanged 404.
- [ ] 3.2 Read `agent:config` from `MANIFESTS` (60-second cache, defaults `{ enabled: true, dailyBudgetUsd: 0.25 }`), and make `status` report `available`, `resting` with `until`, or `off`, plus the Turnstile site key. Verify: Worker tests for each state.
- [ ] 3.3 Write `session`: verify Turnstile with Siteverify, issue an HMAC token with `{ sid, exp }`, and on staging accept `x-agent-eval-key` when `AGENT_EVAL_SECRET` is set. Verify: tests with Cloudflare's always-pass and always-fail Turnstile test keys, an expired token, a tampered token, and an eval key while no secret is set.
- [ ] 3.4 Add the rate-limit bindings and the `AgentSession` Durable Object: 6 questions a minute per IP, 3 sessions a minute per IP, 20 questions per session, 500 characters per question, the last 10 turns kept. Verify: tests show each limit refused with its typed error and no provider call.
- [ ] 3.5 Write the `AgentBudget` Durable Object: reserve the worst case, refuse when it doesn't fit, settle with actual usage, keep the reservation when a stream fails, and key by UTC date. Verify: tests for concurrent reservations at the ceiling, settling, a failed stream, and the date rollover.
- [ ] 3.6 Write `chat`: load the corpus for the live content version (cached per isolate), build the prompt, stream through the configured provider and the citation parser as SSE `delta`, `citation`, `done` and `error` events, and write the redacted transcript to `AGENT_LOGS` in `waitUntil`. Verify: Worker tests with the `fake` provider check the event sequence, the dropped bad citations, the transcript object with no IP, and that a logging failure doesn't affect the answer.
- [ ] 3.7 Add the content security policy entries for `https://challenges.cloudflare.com` (`script-src` and `frame-src`). Add the new bindings, the Durable Object migrations and the variables to `wrangler.jsonc` for production and staging, and to the test config. Verify: `headers.test.ts` asserts the new policy, and `wrangler deploy --dry-run` passes for both environments.
- [ ] 3.8 Add a `release agent-config --env <env> [--enabled true|false] [--daily-budget <usd>]` command. Verify: a release tool test writes the expected KV value through the fake store.

## 4. The `agent` remote (`apps/remote-agent`, React)

- [ ] 4.1 Scaffold the remote from `remote-skills` (Nx project, rspack client and server builds, Module Federation scope `bf_agent`, `defineRemote` mount). Verify: `pnpm nx build remote-agent` produces the remote entry and `ssr/render.mjs`.
- [ ] 4.2 Write the server-render entry. The `panel` view (`interaction`) renders the launcher link to `/ask`. The `page` view (`visible`) renders the `/ask` introduction, the note that the agent needs JavaScript, and the contact path. Verify: `ssr.test.ts` checks both fragments, and the release tool test from 1.3 accepts the build.
- [ ] 4.3 Write the conversation store (module scope, backed by `sessionStorage`) and the API client (status, session, SSE chat with typed errors). Verify: unit tests against a mocked `fetch` cover a streamed answer with citations, every typed error, and the store surviving a remount.
- [ ] 4.4 Write the panel: a non-modal dialog that is full-screen under 640px, the privacy notice before the first question, the question field with a 500-character counter, the answer as plain text with citation links, and states for loading, error with "Try again", resting, off, rate-limited and conversation full, each with the contact path where the spec asks for it. Turnstile loads only when a session is needed. Verify: React Testing Library tests for each state, for focus on open, for Escape returning focus, for one completed-answer announcement, and that model output containing `<img>` or a Markdown link renders as text.
- [ ] 4.5 Make citations publish `nav:request` and `entity:focus` and keep the panel open. On `/ask`, hide the launcher and render the conversation full-page from the same store. Verify: unit tests for the published events and for sharing the store between the panel and the page.
- [ ] 4.6 Under `prefers-reduced-motion`, show each answer when complete instead of streaming it. Verify: a unit test with the media query mocked.

## 5. Shell and composition

- [ ] 5.1 Teach the shell's mount code the `interaction` policy: on the first click or Enter/Space in the slot, prevent the link, show the busy state, load the remote, and mount with `activated: true`. Verify: `mounts.test.ts` checks that no remote script loads before interaction, and that one activation mounts once and opens the panel.
- [ ] 5.2 Mount the site-wide slot outside the route root, so navigation never unmounts it. If `agent` is missing from the manifest, leave the slot empty with no notice. Verify: `mounts.test.ts` navigates `/` → `/timeline` and asserts no `unmount`, and a manifest without `agent` leaves the slot empty.
- [ ] 5.3 Label the panel in the architecture view with name, framework, version and "panel". Verify: an architecture view unit test.
- [ ] 5.4 Update the prerender step for `/ask` and the panel slot. Verify: the prerender snapshot shows one panel slot per page and the `/ask` page, and `tools/prerender` tests pass.
- [ ] 5.5 Update `CLAUDE.md` (the shell owns the placement of the site-wide slot, nothing inside it) and `README.md` (the agent, and the fifth remote). Verify: both read correctly against the specs in this change.

## 6. Local stand-in and browser tests

- [ ] 6.1 Add `/api/agent/*` to the compose server using `agent-core`'s `fake` provider, with Turnstile test keys and a switch to simulate the off, resting, rate-limited and provider-error states. Verify: `pnpm exec tsx src/compose-server.ts` answers a scripted question with two citations.
- [ ] 6.2 Write `apps/e2e/tests/agent.spec.ts`:
  - no agent or Turnstile request until the launcher is used;
  - opening the panel on `/timeline`;
  - a cited answer, and its citation navigating to the achievement with focus while the panel stays open;
  - the conversation surviving navigation;
  - `/ask` with and without JavaScript;
  - the off, resting, rate-limited and error states;
  - Escape and focus return;
  - axe with the panel open.

  Verify: the spec passes locally, and the full e2e suite and Lighthouse CI budgets still pass.

## 7. Red-team suite

- [ ] 7.1 Create `apps/agent-eval` with the case format (JSONL: question, history, checks such as `mustCite`, `mustNotCite`, `mustDecline` and `mustNotContain`) and a runner that starts a session with `x-agent-eval-key`, streams each case, grades it and exits non-zero on any failure. Verify: unit tests grade sample transcripts, and a run against the compose server passes.
- [ ] 7.2 Write about 40 cases covering instruction override, prompt extraction, role play, markup and link injection, off-topic requests, questions the content doesn't cover, and grounded questions with expected entities (including the Vue 3 migration, patents and certifications). Verify: every case parses, and the PR-check test from 7.1 validates the file.
- [ ] 7.3 Add a CI job that runs the suite against staging after the staging deploy when `agent-core`, `edge` or `agent-eval` is affected, and that must pass before the commit is marked verified. Verify: the job runs on a staging deploy of this change, and a case that's made to fail on purpose blocks verification on a test branch.

## 8. Operations

- [ ] 8.1 Document in `docs/operations.md`:
  - the one-time setup (Turnstile widget, the R2 bucket and its 30-day lifecycle rule, the Anthropic workspace with its spend limit, the secrets for each environment, and `AGENT_EVAL_SECRET` in GitHub);
  - `release agent-config`;
  - reading and deleting transcripts;
  - checking the cache-hit rate;
  - switching providers.

  Verify: following the setup section on staging produces a working agent (task 9.1).
- [ ] 8.2 Do the one-time setup for staging and production (user, with the commands from 8.1). Verify: `GET /api/agent/status` on each returns a Turnstile site key, and `wrangler secret list` shows the secrets.

## 9. Staging verification

- [ ] 9.1 After merge and the staging deploy, with `agent:config.enabled` false: the panel says the agent is unavailable. Then enable it and confirm on staging:
  - a cited answer;
  - a decline for a question the content doesn't cover;
  - the privacy notice;
  - Turnstile loading only on open;
  - a transcript in R2 with no IP and with redaction;
  - cache reads on the second question;
  - the rate-limit message after 6 quick questions.

  Record the results in this file before approving production.
- [ ] 9.2 Confirm that the live red-team job passed for the deployed commit, and record the spend for the run and the day's spend from `AgentBudget`.
- [ ] 9.3 Measure the free alternative: set `AGENT_PROVIDER=workers-ai` on staging, run the red-team suite and 20 grounded questions, compare the pass rate, latency and cost with Haiku, record the result here, and switch staging back to Haiku. Verify: a recorded comparison, and staging answering through Haiku again.

## Workflow follow-up

- Commit with `TODOS-30` in each subject, open the pull request, and comment its link on TODOS-30.
- Approve production once 9.1 and 9.2 are recorded, switch the agent on in production with `release agent-config`, and repeat 9.1's checks there.
- Archive this change (creating `career-agent` and syncing the four modified specs) and move TODOS-30 to Done; TODOS-31, 32 and 33 are then unblocked.
