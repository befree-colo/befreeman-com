## MODIFIED Requirements

### Requirement: Entity focus coordination
When an entity focus event is published, every mounted remote that displays the referenced entity SHALL visually highlight it and bring it into view. An entity focus event SHALL be able to name any entity type the career content defines: the profile, a role, an achievement, a case study, a skill, or a patent.

#### Scenario: Focusing a role highlights it across remotes
- **WHEN** an `entity:focus` event for a role is published while the timeline and achievements remotes are mounted
- **THEN** the timeline highlights and scrolls to that role, and the achievements remote highlights achievements linked to that role

#### Scenario: Focus on an entity no remote displays
- **WHEN** an `entity:focus` event references an entity that no mounted remote displays
- **THEN** no error is raised and the page is unchanged

#### Scenario: Focusing a patent
- **WHEN** an `entity:focus` event for a patent is published while the patents remote is mounted on `/patents`
- **THEN** the patents remote highlights and scrolls to that patent
