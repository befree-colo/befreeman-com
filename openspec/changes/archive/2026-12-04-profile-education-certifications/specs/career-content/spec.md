# Spec Delta

## ADDED Requirements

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
