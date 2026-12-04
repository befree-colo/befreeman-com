# career-content Specification

## Purpose

Defines the single source of truth for Brian's career information (profile, roles, achievements, case studies, and skills), how it is validated, and how it is delivered to the site and, later, the career agent.

## Requirements

### Requirement: Structured career content model
Career content SHALL be organized as typed entities: one profile, plus roles, achievements, case studies, skills, and patents. Each entity SHALL have a stable, unique, URL-safe identifier.

#### Scenario: Entity identifiers are stable references
- **WHEN** an achievement references the role it was earned in by that role's identifier
- **THEN** consumers can resolve the reference to exactly one role

#### Scenario: Patents are delivered with the rest of the content
- **WHEN** the content contains patents and the content bundle is built
- **THEN** the bundle includes every patent, newest issue date first, alongside the profile, roles, achievements, case studies, and skills

### Requirement: Achievements carry evidence
Each achievement SHALL include a title, a summary, its associated role, the technologies involved, and at least one impact statement. Quantified metrics SHALL be optional.

#### Scenario: Achievement missing an impact statement
- **WHEN** the content contains an achievement with no impact statement
- **THEN** content validation fails and names the offending achievement

### Requirement: Build-time content validation
The build SHALL fail if any content entity violates its schema, references an identifier that does not exist, or reuses an identifier.

#### Scenario: Dangling reference
- **WHEN** an achievement references a role identifier that does not exist
- **THEN** the build fails with an error naming the achievement and the missing role identifier

#### Scenario: Valid content
- **WHEN** all content entities satisfy their schemas and all references resolve
- **THEN** validation passes and the build produces the content bundle

### Requirement: Single content bundle for all consumers
Validated content SHALL be published as one versioned bundle that the shell, every remote, the pre-rendering step, and future agent services consume, so all of them show the same facts.

#### Scenario: Content update without remote redeploy
- **WHEN** an achievement's text is corrected and only the content bundle is redeployed
- **THEN** every remote displaying that achievement shows the corrected text on the next page load, without being rebuilt

### Requirement: Placeholder content is identifiable
Content that stands in for unsupplied real material SHALL be explicitly marked as placeholder, and production builds SHALL report how many placeholder entities remain.

#### Scenario: Production build with placeholders
- **WHEN** a production build runs while placeholder entities exist
- **THEN** the build succeeds and prints a warning listing the count of placeholder entities by type

### Requirement: Patents carry their public record
Each patent SHALL include a title, its U.S. publication number, its issue date, its assignee, and a short summary. A patent MAY reference the role it was invented in. The build SHALL fail if a publication number is malformed or used by more than one patent, or if a referenced role does not exist.

#### Scenario: Valid patent
- **WHEN** a patent has a title, publication number `US12530268B2`, issue date `2026-01-20`, assignee `Dell`, and a summary
- **THEN** content validation passes and the patent appears in the content bundle

#### Scenario: Malformed publication number
- **WHEN** a patent's publication number is `12530268` with no country code or kind code
- **THEN** content validation fails and names the offending patent

#### Scenario: Duplicate publication number
- **WHEN** two patents share the publication number `US11841965B2`
- **THEN** content validation fails and names both patents

#### Scenario: Patent references a missing role
- **WHEN** a patent references a role identifier that does not exist
- **THEN** the build fails with an error naming the patent and the missing role identifier

### Requirement: Profile records education and certifications
The profile MAY list education entries, each with a degree and an institution and optionally a year. It MAY also list certifications, each with a name and an issuer and optionally a year-month. The build SHALL fail if an entry is missing a required field or has a malformed date. Both lists SHALL be delivered in the content bundle, and a profile without them SHALL remain valid.

#### Scenario: Profile with education and certifications
- **WHEN** the profile lists the degree `B.S. Computer Science` from `Metropolitan State University of Denver`, and the certification `Certified SAFe 4 Scrum Master` from `Scaled Agile` dated `2019-12`
- **THEN** content validation passes and the bundle's profile contains both entries in the order written

#### Scenario: Profile without education or certifications
- **WHEN** the profile lists neither education nor certifications
- **THEN** content validation passes and the bundle's profile has empty education and certification lists

#### Scenario: Certification with a malformed date
- **WHEN** a certification's date is `Dec 2019`
- **THEN** content validation fails and names the profile

#### Scenario: Education entry missing its institution
- **WHEN** an education entry has a degree but no institution
- **THEN** content validation fails and names the profile

### Requirement: Career agent can cite education and certifications
The career-agent corpus SHALL include the profile's education and certifications in the profile's citeable text.

#### Scenario: Corpus includes a certification
- **WHEN** the profile lists the certification `Certified SAFe 4 Scrum Master` from `Scaled Agile`
- **THEN** the profile's corpus chunk text contains that certification's name and issuer
