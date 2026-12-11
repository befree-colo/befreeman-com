## MODIFIED Requirements

### Requirement: Content sections are remotes
Every page section that presents career content SHALL be implemented by a remote that owns its route prefix and is released independently. The shell SHALL own only the site chrome (header, navigation, footer, contact path, theme, and the home page hero introduction), routing, the not-found page, the architecture view, the loading and error states of remote slots, and the choice and order of remote slots on each route. The shell SHALL NOT render any markup inside a remote's slot other than those loading and error states.

#### Scenario: A new content page is added
- **WHEN** a page presenting career content, such as patents, is added to the site
- **THEN** it is served by a remote listed in the deployment manifest, its pre-rendered HTML is that remote's server-rendered view, it is mounted through the uniform mount contract, and it is not rendered solely by the shell

#### Scenario: The shell renders a route
- **WHEN** the shell matches any route other than the not-found page
- **THEN** that route's career content appears inside at least one remote slot

#### Scenario: Section headings belong to the remote
- **WHEN** a section shows an eyebrow, heading, or introduction for its content, such as "Patents" and its patent count
- **THEN** the remote renders it, in both its server-rendered and mounted views, inside that remote's slot rather than in shell markup around the slot

#### Scenario: Slot before its view arrives
- **WHEN** a page's HTML is generated for a route with remote slots
- **THEN** each slot is empty apart from what marks which remote and view it holds, and contains no copy of the section's content
