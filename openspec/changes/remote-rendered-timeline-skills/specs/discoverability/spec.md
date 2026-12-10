# Spec Delta

## MODIFIED Requirements

### Requirement: Pre-rendered content pages
The home page, every achievement detail page, and the Timeline, Skills, and Patents pages SHALL be served as pre-rendered HTML that contains that page's primary career content, readable without JavaScript.

#### Scenario: Crawler fetches the home page without JavaScript
- **WHEN** a client without JavaScript requests `/`
- **THEN** the HTML response contains the profile name, headline, summary, achievement titles, the roles in the Timeline preview, the skills in the Skills preview, and the titles of the patents in the Patents preview

#### Scenario: Crawler fetches an achievement page
- **WHEN** a client without JavaScript requests `/achievements/<id>`
- **THEN** the HTML response contains that achievement's title, summary, and impact statements

#### Scenario: Crawler fetches the Timeline page
- **WHEN** a client without JavaScript requests `/timeline`
- **THEN** the HTML response contains every role's title, company, dates, and summary

#### Scenario: Crawler fetches the Skills page
- **WHEN** a client without JavaScript requests `/skills`
- **THEN** the HTML response contains every skill's name and proficiency, grouped by category

#### Scenario: Crawler fetches the Patents page
- **WHEN** a client without JavaScript requests `/patents`
- **THEN** the HTML response contains every patent's title, publication number, and Google Patents link

#### Scenario: Content changes without a shell release
- **WHEN** a new content bundle that adds a patent, a role, or a skill is promoted and the shell is not rebuilt
- **THEN** the next HTML response for `/patents`, `/timeline`, or `/skills` contains the new entry
