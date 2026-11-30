# Proposal

## Why

The `job-application` skill now builds every tailored resume only from `libs/content/content/`, read from the public
GitHub repo. That content is much thinner than Brian's recent resumes, and it has nowhere to put a degree or a
certification, so a resume built from it loses that material. Jira TODOS-70 collects the missing facts and asks for the
content to become the complete source of truth.

## What Changes

- The profile gains two optional lists: **education** (degree and institution, with an optional year) and
  **certifications** (name and issuer, with an optional `YYYY-MM` date). The content validator checks them like every
  other field, and they travel in the content bundle. A profile without them stays valid.
- The career-agent corpus includes the profile's education and certifications in the profile chunk, so the agent can
  cite them.
- No page shows education or certifications yet. This change makes them data only. Showing them later is a separate
  change, owned by a remote, because the shell renders no career content of its own.
- The README's profile table documents both lists.
- Adds TODOS-70's resume-only facts as content, with Brian's decisions applied:
  - new skills
  - updated LivePerson, Dell and Avaya roles, with the Dell company renamed to "Dell Technologies"
  - richer existing achievements
  - eight new achievements
  - a Syntrix case study
  - education and certifications in `profile.md`

  Customer and business details are left out at Brian's request (no customer names, brand counts, commercial deals,
  pilot results, or "at the CTO's request"). The client SDK's customer is "a large enterprise customer".

Out of scope: displaying education or certifications on the site, and rewriting the profile's value statement and
summary. Brian will approve any profile wording separately.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `career-content`: the content model now includes the profile's education and certifications. A new requirement says
  what each entry must carry and how it is validated.

## Impact

- **Remote ownership:** no remote changes code. The new achievements and the case study appear through the achievements
  remote, the role updates through the timeline remote, and the new skills through the skills remote. The Dell rename
  also shows in the role line of every Dell patent, through the patents remote. All of them pick the changes up from the
  content bundle. The shell renders none of the new content.
- **`libs/content`:**
  - the profile schema and its types
  - the corpus profile chunk
  - schema, load and corpus tests
  - the README
  - content files under `content/`: `skills.yaml`, three roles, five updated and eight new achievements, one new case
    study, `profile.md`
- **Deploy:** a change under `libs/content` marks the remotes that import `@befreeman/content` as affected, so the merge
  deploy releases them along with content and the Worker. TODOS-64's content-only release check is run by hand on
  staging from this branch before merge (see tasks).
