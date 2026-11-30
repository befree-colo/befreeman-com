# Design

## Context

`profileSchema` in `libs/content/src/schema.ts` is a Zod object. The loader validates `profile.md`'s frontmatter with it
and reports issues against the `profile` entity, then publishes the parsed profile in the bundle (with `email` swapped
for a contact token). Consumers read the bundle as typed JSON and don't re-validate it. Zod strips unknown keys, so
remotes built before this change ignore the new fields.

## Goals / Non-Goals

**Goals:**
- Give education and certifications a typed, validated place in the profile frontmatter that the `job-application`
  skill can read from the repo.
- Keep every existing `profile.md` valid with no edits.

**Non-Goals:**
- Showing these lists on any page. That would be a remote's change, never shell markup.
- Modelling degrees and certifications as separate entities with their own IDs, files or URLs.

## Decisions

### 1. Two lists in the profile frontmatter, not new entity types
Education and certifications describe the person, not a piece of work, and there are only a few of them. Lists in
`profile.md` keep them next to the name and links. Separate `education/*.md` files would bring IDs, references and
loader code for no consumer benefit. *Alternative:* a `credentials.yaml` file next to `skills.yaml`. Rejected because it
adds a file and a loader path for three to six lines of data.

### 2. Entry shapes
- `education: [{ degree, institution, year? }]`. `year` is an integer from 1900 to 2100. No graduation year is known
  today, so it stays optional.
- `certifications: [{ name, issuer, date? }]`. `date` reuses `yearMonthSchema` (`YYYY-MM`), like achievements.

Both lists default to `[]`, so consumers always get an array. Each HackerRank skill certificate is its own entry
(`Java (Basic)`, `Angular (Basic)`, `Angular (Advanced)`, `CSS (Basic)`, all from HackerRank, `2025-02`), so each can
be listed or omitted on its own. *Alternative:* a free-text `credentials: string[]`. Rejected because the resume builder
needs the issuer and date as separate fields to format and filter them.

### 3. Corpus
The profile chunk appends one line per list, e.g. `Education: B.S. Computer Science, Metropolitan State University of
Denver.` and `Certifications: Certified SAFe 4 Scrum Master (Scaled Agile, 2019-12); ...`. Lines for empty lists are
left out, so existing corpus output stays unchanged when the lists are absent.

## Risks / Trade-offs

- **Live remotes receive a bundle with fields they don't know about.** No impact: they read only the fields they type,
  and none re-validates the bundle.
- **Content is public.** Customer and business details are excluded by decision (see proposal). The review checks the
  new content files for names, counts and deal language before merge.
- **The merge deploy is not content-only.** Nx marks the remotes that import `@befreeman/content` as affected, so CI
  releases them too. TODOS-64 check 7.1 needs a content-only release, so it runs by hand on staging from this branch:
  `publish content` and `promote content`. ui and remote versions stay unchanged, and the Dell rename makes the
  re-rendered `/patents` visibly different. The merge deploy then releases the same content hash, which is already
  published, and `deploy` treats it as such.

## Migration Plan

No migration. Existing profiles validate unchanged. Rollback is `release rollback content`, or reverting the commit.
