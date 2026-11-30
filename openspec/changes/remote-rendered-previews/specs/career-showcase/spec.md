# Spec Delta

## ADDED Requirements

### Requirement: Patents preview on the home page
The home page SHALL include a Patents section after the skills section that states how many patents there are, shows the three most recently issued with their title, formatted publication number, and issue date, and links to the Patents page. The section, including its heading, SHALL be rendered by the patents remote.

#### Scenario: Visitor scrolls the home page
- **WHEN** a visitor reaches the Patents section on `/`
- **THEN** it shows the patent count, the three newest patents with title, number, and issue date, and a link to `/patents`

#### Scenario: Fewer than three patents
- **WHEN** the content has two patents
- **THEN** the section shows both and the count reads two
