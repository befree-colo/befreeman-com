# Proposal: Career agent (TODOS-30)

## Why

A recruiter or hiring manager reading befreeman.com has to piece together an answer to "has he done X?" from several pages. A career agent that answers in plain language, strictly from the site's curated content and with links to the evidence, gets them there in one question. It also shows the agentic work the site claims, on the site itself. The content package already exports a citeable corpus (`toCorpus()`) and the event bus already carries `nav:request` and `entity:focus`, and the Worker reserves `/api/*` for this. TODOS-31, 32 and 33 build on the agent, so it comes first.

## What Changes

- **A new `agent` remote, built with React, that owns the career agent's UI.** It renders a chat panel that is available on every page, and it owns a new `/ask` route that shows the same conversation full-page. Its server-render entry publishes a `panel` view (a launcher button, no JavaScript until it is used) and a `page` view for `/ask`, like every other remote.
- **The shell gets one site-wide slot.** Every route, including the not-found page, carries the agent's `panel` slot after the main content. The shell renders only the slot's loading and error states, as it does for every other slot. The architecture view labels the panel like any other remote.
- **A new JavaScript policy, `interaction`.** A view declared `interaction` loads its remote's JavaScript only when the visitor activates it. The panel uses it, so pages that never open the agent load none of its code.
- **An agent API on the Worker under `/api/agent/`.** `GET status` reports whether the agent is available, `POST session` starts a session after the human check, and `POST chat` answers from the live content bundle's corpus, streams the answer, and returns citations that it has checked against the corpus. It calls the model through a provider interface. The default provider is Claude Haiku 5.5 through the Anthropic API, and a Workers AI provider (Gemma 4 26B) is built so it can be measured against the same evaluation set as a free alternative.
- **Guardrails on the API:**
  - Cloudflare Turnstile before a session starts.
  - Per-IP and per-session rate limits, and limits on question length and conversation length.
  - A global daily token budget that stops the agent for the rest of the day when it runs out. Spend can never exceed the budget, whatever the traffic.
  - A kill switch that turns the agent off without a deploy.
  - Anonymized transcript logging (no IP addresses, email addresses or phone numbers stored) kept for 30 days, with a privacy notice in the panel before the first question.
  - Prompt-injection hardening, and a red-team suite: deterministic guardrail tests on every pull request, and a live suite against the real model before production.
- **Citations drive the rest of the site.** Activating a citation publishes `nav:request` to the cited page and `entity:focus` for the cited entity. Patents become a focusable entity type.
- **The Worker accepts `POST` only on `/api/agent/session` and `/api/agent/chat`, and only from its own origin.** Every other path still allows only `GET` and `HEAD`.
- **The content security policy allows Cloudflare Turnstile** (`challenges.cloudflare.com`) as the one script and frame source outside the site's own origin.

## Capabilities

### New Capabilities

- `career-agent`: how the agent answers (grounded in the career content, with checked citations, declining what the content doesn't cover), how visitors reach it, and the guardrails that bound its cost, abuse and privacy.

### Modified Capabilities

- `microfrontend-composition`: adds a site-wide remote slot that the shell places on every route, and the architecture view's label for it.
- `remote-rendering`: adds the `panel` view and the `interaction` JavaScript policy.
- `cross-app-messaging`: patents join the entity types that `entity:focus` can name.
- `remote-deployment`: same-origin delivery gains one named exception, the Turnstile script, which the agent remote loads only when a visitor opens the panel.

## Impact

- **Owner:** the new `agent` remote (`apps/remote-agent`, React) owns all of the agent's UI, in both its server-rendered and mounted views. The shell only places the site-wide slot.
- **New code:**
  - `apps/remote-agent`: the remote, with its server-render entry, built like `remote-skills`.
  - `libs/agent-core`: the prompt, the corpus formatting, citation checking, the provider interface and the Anthropic, Workers AI and test providers. The Worker uses it, and the red-team suite runs against it.
  - `apps/edge/src/agent/`: the API route, Turnstile verification, rate limits, the budget, and logging.
  - `apps/agent-eval`: the red-team and grounding cases, and the runner that grades them against a deployed agent.
- **Changed code:**
  - `libs/mfe-contract`: the `agent` entry in `REMOTE_REGISTRY`, the `panel` view, the `interaction` policy, and the `patent` entity type.
  - `libs/page-templates`: the `/ask` route, and the site-wide slot in every page template.
  - `apps/shell`: mounting the site-wide slot and loading its remote on interaction.
  - `apps/edge`: the `POST` route, the content security policy, and new bindings.
  - `tools/release`: `PROJECT_ARTIFACTS` gains `agent`.
  - `tools/prerender`: the `/ask` page and the panel slot.
  - `apps/remote-patents`: highlights a patent on `entity:focus`, which it doesn't do yet.
  - `apps/e2e`: tests for the panel, `/ask` and citations, and a stand-in agent API in the local compose server.
  - `.github/workflows/ci.yml`: the live red-team run against staging before production.
- **New dependencies:** `@anthropic-ai/sdk` in the Worker, and the Turnstile client script (loaded by the agent remote, not bundled).
- **New Cloudflare resources** in staging and production:
  - a Durable Object for the daily budget;
  - Workers rate-limiting bindings;
  - an R2 bucket for transcripts with a 30-day lifecycle rule;
  - a Turnstile widget;
  - an AI binding for the Workers AI provider.
- **New secrets** in both environments, and in GitHub for the live red-team run:
  - `ANTHROPIC_API_KEY`, from an Anthropic workspace with its own spend limit;
  - `TURNSTILE_SECRET`;
  - `AGENT_SESSION_SECRET`;
  - `AGENT_EVAL_SECRET` (staging and GitHub only), which lets the red-team run start a session without the human check.
- **Cost:** about $0.0005 per question on Claude Haiku 5.5 with the corpus cached. The daily budget caps it, for example at $0.25 a day.
- **Docs:** `README.md`, `docs/operations.md` (the kill switch, budget, secrets, and reading or deleting transcripts), and `CLAUDE.md` (the site-wide slot as part of what the shell owns).
