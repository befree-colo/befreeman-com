# Tasks

## 1. Profile schema (`libs/content`)

- [x] 1.1 Add `education` (`{ degree, institution, year? }`) and `certifications` (`{ name, issuer, date? }`) to `profileSchema`, both defaulting to `[]`, and export their types; verify `schema.test.ts` covers a valid profile with both lists, a profile without them (empty arrays), a certification dated `Dec 2019` rejected, and an education entry without an institution rejected
- [x] 1.2 Verify through `load.test.ts` that the loader's issues name `profile.md` for an invalid entry and that the bundle's profile carries both lists in the order written
- [x] 1.3 Append `Education:` and `Certifications:` lines to the corpus profile chunk, omitted when empty; verify `corpus.test.ts` finds the certification's name and issuer in the profile chunk and that a profile without the lists produces the same text as before
- [x] 1.4 Document both lists in the README's `profile.md` table; verify the field names and date formats match the schema

## 2. Content from TODOS-70 (`libs/content/content`)

- [x] 2.1 `skills.yaml`: add the ticket's new skills with its suggested proficiencies (keep `containerization`); verify `content:validate` passes and the skill IDs are unique
- [x] 2.2 Roles: LivePerson (`end: 2026-11`, new responsibilities with the SDK customer as "a large enterprise customer", body), Dell (company "Dell Technologies", PPDM, IDPA Akka/RabbitMQ, Spring Boot and DPC responsibilities, body), Avaya 1999 (ECMA-323 work on Application Enablement Services); verify `content:validate` passes
- [x] 2.3 Update the existing achievements: `ai-simulation-platform` (Syntrix description, "one of the founding architects and lead engineers", persona assistant, library backend, prototype-first, 10 releases and ~24 requests, no brand counts, deals or pilot), `first-contentful-paint`, `vue-3-migration` and its case study, `idpa-product-of-the-year`, and `common-ux-component-library` (department-wide, met company UX standards, adopted by at least 3 product teams); verify `content:validate` passes
- [x] 2.4 Add the eight new achievements and `case-studies/syntrix-concept-to-production.md`, with the MCP line as "designed adding MCP capabilities to the NestJS backend" and no "at the CTO's request"; verify `content:validate` passes and every `role`, `skills`, `caseStudy` and `achievements` reference resolves
- [x] 2.5 Add education and certifications to `profile.md`; verify `content:validate` passes
- [x] 2.6 Scan every changed content file for customer names, brand counts, commercial deals, pilot results and "CTO"; verify `grep -riE "carrier|gaming|brands|paid|commercial|CTO|NPS|pilot" libs/content/content` turns up nothing new

## 3. Integration

- [x] 3.1 Run `pnpm nx run content:validate`, `pnpm nx test content` and `pnpm nx run content:bundle`; verify all three pass with no new placeholder warnings
- [x] 3.2 Run the site locally; verify the new achievements and the Syntrix case study render on `/achievements`, the role updates on `/timeline`, the new skills on `/skills`, and "Dell Technologies" in the Dell patents' role lines on `/patents`
- [x] 3.3 TODOS-64 check 7.1 (content-only release): from this branch, `publish content` and `promote content` on staging; verify `/patents` serves a re-rendered fragment that shows "Dell Technologies", and that `ui` and every remote kept its version in the staging manifest. Record the result in the TODOS-64 change's 7.1 and in `docs/operations.md`
  - 2026-12-04: content `0d58261a9899` is live on staging and production, and `/patents` on both serves a fragment naming "Dell Technologies" (11 times, no "Dell EMC"). The "every other part kept its version" half was not shown cleanly: the CI deploy of `4e74a55` in the same window lost manifest updates (TODOS-72), so staging's versions were mixed until the 2026-12-04 `--all` deploys

## Workflow follow-up

- Open the PR titled `TODOS-70 …`, and comment the PR link on TODOS-70.
- Archive this change after merge, and archive the TODOS-64 change once 7.1 is recorded.
