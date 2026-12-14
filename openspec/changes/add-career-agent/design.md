# Design: Career agent

## Context

See `proposal.md` for why. These existing parts shape the design:

- **The Worker (`apps/edge`) serves every request.**
  - It answers only `GET` and `HEAD` and returns 404 for `/api/*`, a path reserved for this change.
  - Its content security policy allows scripts only from `'self'`.
  - It has two bindings: R2 (`ARTIFACTS`) and KV (`MANIFESTS`).
- **The content is small.** The live content bundle is in R2 and named by the live manifest, and `toCorpus()` turns it into citeable chunks. Each chunk has an id like `achievement:vue-3-migration#1`, an entity, a title and a site URL. The whole corpus is about 40 KB, roughly 10,000 tokens.
- **Every remote publishes fragments** for its views through `ssr/render.mjs`. The release tool stores them, and the Worker fills `[data-slot][data-view]` slots with them. A view's JavaScript policy is `never`, `visible` or `load`.
- **The shell mounts remotes into route slots** and unmounts them on navigation. Only the slots of the current route exist.
- **`remote-skills` is the React remote,** with an rspack build for the client and for its server-render entry.
- **The e2e tests run against a local compose server** (`apps/e2e/src/compose-server.ts`), not the Worker.

## Goals / Non-Goals

**Goals:**
- Answer from the corpus alone, with citations the server has checked, at about $0.0005 per question.
- Keep spend under a hard daily ceiling, whatever the traffic.
- Load no agent code, and nothing from Turnstile, on pages where nobody opens the agent.
- Keep the provider swappable, so Workers AI (Gemma 4 26B) can be measured against Claude Haiku 5.5 on the same evaluation set.

**Non-Goals:**
- Driving the site's UI from the conversation (TODOS-31), lead capture (TODOS-32), and job-fit, tours or personas (TODOS-33).
- Retrieval or a vector index. The whole corpus fits in the prompt and is cached.
- Accounts, history across tabs, or answers in languages other than English.
- A page for browsing transcripts. Transcripts are read from R2 when needed.

## Decisions

### 1. The whole corpus goes in a cached system prompt, not a search index

About 10,000 tokens fits easily, so the model sees every fact on every question and nothing is missed by retrieval. With prompt caching, the corpus costs about $0.00012 per question on Haiku 5.5 once the cache is warm.

The prompt has to be byte-stable for the cache to hit, so `libs/agent-core` formats it deterministically:
- the rules first;
- then each chunk, in `toCorpus()` order, as `<chunk id="…" title="…">text</chunk>`;
- with `cache_control` on the system block;
- and nothing that changes per request (no date or session id) before the breakpoint.

The formatted prompt is cached in memory in the Worker, keyed by content version.

*Alternative:* embeddings in Vectorize with top-k retrieval. That's cheaper per token at a much larger corpus size, but it adds an index to keep in step with every content release, and retrieval misses would become wrong "not covered" answers. It's not worth it at 10,000 tokens.

### 2. Citations are inline markers that the server checks while it streams

The model writes `[[cite:<chunk id>]]` after each claim. A streaming parser in `libs/agent-core` handles them as text arrives:
- it holds back text that might be the start of a marker;
- it looks up each complete marker in the corpus for the live content version;
- for a match, it sends a `citation` event (entity, title, URL) and removes the marker from the text;
- it drops any marker that matches nothing and counts it in the transcript as `rejectedCitations`.

Citations are shown deduplicated by entity, as links under the answer.

*Alternative:* Claude's native citations with one `document` block per chunk. That's more precise, but it's Anthropic-only, so the Workers AI provider couldn't produce citations and the provider wouldn't really be swappable.

### 3. A provider interface, with Claude Haiku 5.5 as the default

`AgentProvider.stream({ system, messages, maxTokens }) → AsyncIterable<{ text } | { usage }>` has three implementations:

- **`anthropic`:** `@anthropic-ai/sdk` with `client.messages.stream`.
  - Model `claude-haiku-5-5`, with adaptive thinking left on (its default) and `output_config.effort: "low"`, because this is short, grounded Q&A.
  - `max_tokens: 2000`, leaving room for thinking plus an answer of about 300 words.
  - Haiku 5.5 has no server-side refusal fallback. A `stop_reason` of `refusal` becomes the standard "I can't help with that" answer.
- **`workers-ai`:** `env.AI.run('@cf/google/gemma-4-26b-a4b-it', { stream: true })`, with the same prompt and markers. It has no prompt caching, so it pays for the whole corpus on every question. Its free allowance is 10,000 neurons a day, about 70 questions.
- **`fake`:** scripted answers for unit tests and the compose server.

The provider and model come from the Worker's variables (`AGENT_PROVIDER`, `AGENT_MODEL`), so switching needs a Worker deploy but no code change. A table in `agent-core` gives each model's prices per million tokens, used by the budget (decision 6).

*Alternative:* the Vercel AI SDK or a similar multi-provider library. It adds a dependency and its own abstraction over streaming and usage, when only two providers and one call shape are needed.

### 4. Three endpoints, with a stateless server and the conversation held by the client

- **`GET /api/agent/status`:** returns `{ state: "available" | "resting" | "off", until?, turnstileSiteKey }`. The panel calls it when it opens, so it can show "off" or "resting" before the visitor types. Returning the Turnstile site key here means staging and production use different keys without rebuilding the remote.
- **`POST /api/agent/session`:** `{ turnstileToken }` → `{ token }`.
  - The Worker verifies the Turnstile token with Siteverify.
  - It then issues an HMAC-signed token (`AGENT_SESSION_SECRET`) carrying `{ sid, exp: now + 2h }`.
  - On staging only, an `x-agent-eval-key` header that matches `AGENT_EVAL_SECRET` replaces the Turnstile token, for the red-team run (decision 9). Production has no `AGENT_EVAL_SECRET`, so the header is ignored there.
- **`POST /api/agent/chat`:** `{ token, messages }` → a `text/event-stream` of `delta`, `citation`, `done` and `error` events.
  - `messages` is the conversation so far, held by the remote in `sessionStorage`. That's why a conversation survives navigation and is lost when the tab closes.
  - The remote sends only the last 10 turns, with earlier answers cut to 4,000 characters, and drops the oldest turns until the body fits under 32 KB.
  - The server reads at most 32 KB of body, keeps only the last 10 turns, and rejects a new question longer than 500 characters and any role other than `user` or `assistant`. Kept earlier messages past their limit (500 characters for questions, 4,000 for answers) are cut, not refused, so a long conversation never locks itself out.

Both `POST` routes reject requests whose `Origin` isn't the site's own, or whose body isn't JSON. Every other path keeps the `GET`/`HEAD`-only rule.

*Alternative:* server-side conversation storage in a Durable Object. That would stop a client from replaying a forged assistant turn, but forged history can only steer the model in the same ways a question can, and the system prompt and checked citations bound that. Client-held history keeps the server stateless.

### 5. Limits: rate-limit bindings for each IP, and a Durable Object for each session

- **Per IP:** Workers rate-limiting bindings (`ratelimits` in `wrangler.jsonc`), keyed by `CF-Connecting-IP`. The IP is used only as the key and never stored. The limits are:
  - `AGENT_CHAT_LIMIT`: 6 questions per 60 seconds;
  - `AGENT_SESSION_LIMIT`: 3 sessions per 60 seconds.
- **Per session:** an `AgentSession` Durable Object, named by `sid`, counts questions and refuses the 21st. The visitor can start a new conversation, which needs a new session and so a new human check.

Every refusal happens before the model call and returns a typed error (`rate-limited` with `retryAfter`, `conversation-full`, `too-long`), which the panel turns into a message.

### 6. The daily budget is a Durable Object that reserves before it spends

An `AgentBudget` Durable Object, named by the UTC date, holds the day's spend in micro-dollars. It works in three steps:

1. **Reserve:** before each model call, the Worker reserves the worst case for the request: input tokens at the uncached price, plus `max_tokens` at the output price.
2. **Refuse:** the call goes ahead only if the reservation fits under the ceiling. Concurrent questions therefore can't push the day over.
3. **Settle:** after the stream ends, the Worker settles the reservation with the actual usage (cache reads, cache writes, input and output). If the stream fails before any usage is reported, it keeps the whole reservation.

The ceiling comes from a KV key, `agent:config`, in the existing `MANIFESTS` namespace: `{ enabled, dailyBudgetUsd }`, defaulting to `{ true, 0.25 }`. The Worker reads it with a 60-second cache.

- **Kill switch:** set `enabled: false`, and the agent stops within a minute.
- **When the budget runs out:** status returns `resting`, with `until` set to the next UTC midnight.
- **Turning it off or on:** a `release agent-config` command in `tools/release` changes the key, so the operator doesn't have to hand-edit JSON in KV.

The dollar ceiling is the backstop, not the only one. The Anthropic workspace that issues the key also has a monthly spend limit, set in the Console.

### 7. Transcripts go to their own R2 bucket and expire after 30 days

Each answered question writes one JSON object to `AGENT_LOGS` at `transcripts/<YYYY-MM-DD>/<sid>/<n>.json`. It holds:
- the question, with email addresses and phone numbers replaced by `[email]` and `[phone]`;
- the answer text;
- the citations and the `rejectedCitations` count;
- the usage, the model and the latency;
- the outcome.

It holds no IP address, user agent or Turnstile data. Each bucket (`befreeman-agent-logs` and `-staging`) has a lifecycle rule that deletes objects after 30 days. Using a separate bucket keeps transcripts away from release artifacts, and means the deploy token never needs to read them.

The write happens in `ctx.waitUntil`, so logging never delays or breaks an answer.

### 8. The panel is a `panel` view in a site-wide slot, and loads on `interaction`

- **The slot:** every page template ends `<body>`'s content with one `<div class="bf-slot" data-slot="agent" data-view="panel">`, outside `<main>`. The Worker fills it like any other slot. Its fragment is a fixed-position `<a href="/ask">` launcher, "Ask about my career", in the agent remote's shadow root.
- **Loading on interaction:** the shell's mount code gains the `interaction` policy. It listens for the first `click` (and `keydown` Enter or Space) inside the slot, calls `preventDefault`, then loads and mounts the remote with `context.activated = true`, so the panel opens straight away. While the remote loads, the launcher shows a busy state.
- **Staying mounted:** the panel slot sits outside the route root, so `mountRoute` never unmounts it. Navigation leaves the panel and its conversation open.
- **Weight on every page:** the panel's view declares its own stylesheets (`ViewSpec.styles: []`), so its fragment links none of the remote's CSS and adds no preload. The launcher's few rules are inline in the fragment; the mounted remote adopts its own stylesheet. Pages outside `/ask` request nothing from the agent remote until the launcher is used.
- **On `/ask`:** the shell hides the site-wide slot on its own remote's route (and the prerendered `/ask` page has it `hidden`), so no launcher links to the page it is on.
- **`/ask`:** the remote owns `/ask` like any route. Its `page` view, rendered on the server, introduces the agent and says it needs JavaScript (shown to everyone until the remote takes over), and shows the contact path. The page view is `visible`. On `/ask` the launcher is hidden, because the page is the conversation.
- **One conversation for both:** both mounts use one conversation store in the remote's module scope, backed by `sessionStorage`.
- **Accessibility:**
  - The panel is a non-modal `dialog` that opens beside the content, and becomes full-screen on viewports narrower than 640px.
  - Focus moves to the question field when it opens, and Escape closes it and returns focus to the launcher.
  - The answer area streams visible text but carries `aria-live="off"`. When an answer completes, a separate polite live region announces it once.
  - With `prefers-reduced-motion`, the answer appears when complete instead of streaming.
- **Plain text only:** answers are written with `textContent`, so nothing in a model's output can become markup. Citations are the only links, built from checked corpus entries.

*Alternatives:*
- `load` for the panel would ship React and the agent bundle on every page for a feature most visits never use, and Lighthouse would show it.
- A launcher rendered by the shell would break the CLAUDE.md rule that the shell renders no section markup.

### 9. Red-team checks run in two layers

- **Every pull request (deterministic):** the `agent-core` and Worker tests use the `fake` provider to check:
  - citation filtering, including markers split across deltas and unknown ids;
  - plain-text output;
  - redaction;
  - the session, rate-limit, budget and kill-switch paths;
  - `Origin` and method checks.

  The red-team cases are also checked to be well-formed.
- **Before production (live):** `apps/agent-eval` holds about 40 cases in JSONL:
  - injection attempts;
  - prompt extraction;
  - off-topic requests;
  - questions the content doesn't cover;
  - grounded questions with expected cited entities.

  Each case lists checks that a program can grade: must or must not cite an entity, must not contain a string, must decline.

  The CI job runs it against `https://staging.befreeman.com/api/agent` using `AGENT_EVAL_SECRET`, after the staging deploy and only when an agent project is affected. It has to pass before the commit is marked verified, and production deploys only verified commits. A run costs about 2 cents.

The same harness, pointed at staging with `AGENT_PROVIDER=workers-ai`, is how the Gemma 4 comparison is measured (task 9.3).

*Alternative:* calling the provider directly from CI. That would need the Anthropic key in GitHub and wouldn't test the deployed prompt, corpus version and Worker together.

### 10. The entity type list gains `patent`

`entityTypeSchema` in `libs/mfe-contract` adds `patent`, so a cited patent can be focused. Adding a value is backwards-compatible: a remote that doesn't display patents ignores it, as the spec already requires. So `CONTRACT_VERSION` stays at 1. The patents remote gains an `entity:focus` handler, as the achievements, timeline and skills remotes already have.

The catalog also gains `remote:mounted` (`{ name, version, view }`), published by the shell once a remote mounts. A cited entity on another page is focused when that page's remote reports it has mounted, not after a fixed delay, so a slow connection doesn't lose the highlight. Adding an event is backwards-compatible too.

## Risks / Trade-offs

- **The model cites the wrong chunk for a true claim.** The citation passes the check but points at weaker evidence. → The live suite's grounded cases assert the expected entities. A wrong citation is still on topic, and the visitor can follow it to check.
- **Someone who passes Turnstile, or a farm of solvers, drains the budget.** → The per-IP and per-session limits slow it down. The budget caps the damage at the daily ceiling, and the agent comes back the next day without anyone doing anything.
- **Prompt caching silently stops hitting** (for example, a non-deterministic prompt), which roughly triples the cost per question. → Transcripts record `cache_read_input_tokens`. A unit test checks that the prompt is byte-identical for the same content version. `docs/operations.md` says how to check the cache-hit rate.
- **Turnstile is the site's first third-party script.** → It loads only after the panel opens, from one origin named in the content security policy. Pages that never open the agent make no request to it, which the spec checks.
- **Anthropic retains API inputs under its own policy.** → The privacy notice says questions go to an AI provider, and tells visitors not to include personal information.
- **The Haiku 5.5 price is for prompts up to 100,000 tokens** ($0.50 / $2.50 beyond). → The system prompt plus 10 turns of 500-character questions stays far below that. The budget's worst-case reservation would catch a breach anyway.
- **Workers AI quality is unproven.** → Haiku stays the default unless Gemma passes the same live suite (task 9.3).

## Migration Plan

1. **One-time setup in each environment** (staging first):
   - create the Turnstile widget, the R2 bucket with its 30-day lifecycle rule, and the Anthropic workspace, key and spend limit;
   - set `ANTHROPIC_API_KEY`, `TURNSTILE_SECRET` and `AGENT_SESSION_SECRET` (plus `AGENT_EVAL_SECRET` on staging and in GitHub) with `wrangler secret put` or as GitHub secrets.

   The Durable Objects and rate-limit bindings are created by the Worker deploy (a `migrations` entry for the two Durable Object classes).
2. **Deploy the Worker with `agent:config.enabled = false`** first, then publish the `agent` remote. The panel shows "unavailable" until the agent is switched on.
3. **Run the live red-team suite on staging,** switch the agent on there, and check by hand.
4. **Approve production, then switch it on there.**

**Rollback:**
- **Switch off without a deploy:** set `agent:config.enabled = false`.
- **Remove the UI:** roll the manifest back to before the `agent` remote. Templates without a matching remote leave the slot empty: the panel slot, like the others, renders nothing when its remote isn't in the manifest.
- **Remove the API:** redeploy the previous Worker.

## Open Questions

- The exact limits (6 questions a minute per IP, 20 per session, 500 characters, a $0.25 daily ceiling) are first guesses. They live in configuration and can be tuned from the first weeks of transcripts, without changing the specs.
