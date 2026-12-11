# Spec Delta

## ADDED Requirements

### Requirement: Achievements preview on the home page
The home page SHALL include an Achievements section that shows the featured achievements, each with its title, role, company, summary, and main technologies, and links to the Achievements page. The section, including its heading, introduction, and "See all achievements" link, SHALL be rendered by the achievements remote and SHALL work without JavaScript.

#### Scenario: Visitor scrolls the home page
- **WHEN** a visitor reaches the Achievements section on `/`
- **THEN** it shows every featured achievement, each linking to `/achievements/<id>`, and a link to `/achievements`

#### Scenario: Achievement with many technologies
- **WHEN** a featured achievement uses more technologies than its card shows
- **THEN** the card says how many more there are

#### Scenario: Filters stay on the achievements page
- **WHEN** a visitor follows the section's link to `/achievements`
- **THEN** every achievement is listed with the technology and role filters
