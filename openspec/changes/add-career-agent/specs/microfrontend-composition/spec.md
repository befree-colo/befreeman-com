## ADDED Requirements

### Requirement: Site-wide remote slot
The shell SHALL place one site-wide slot, for the career agent's `panel` view, on every route including the not-found page, after the page's main content. As with every slot, the shell SHALL render nothing inside it other than its loading and error states. The remote mounted in it SHALL stay mounted across in-app navigation rather than being unmounted and mounted again on each route.

#### Scenario: Panel slot on every route
- **WHEN** a page's HTML is generated for `/`, `/achievements/<id>`, `/skills`, or the not-found page
- **THEN** the page has exactly one agent `panel` slot after its main content

#### Scenario: Navigation keeps the panel mounted
- **WHEN** the agent remote is mounted in the panel slot and the visitor navigates from `/` to `/timeline`
- **THEN** the agent remote is not unmounted, and the timeline remote mounts in the page's own slot

#### Scenario: Panel slot in the architecture view
- **WHEN** the architecture view is on and the agent remote is mounted in the panel slot
- **THEN** the panel is outlined and labeled with the name `agent`, the framework `react`, its version from the manifest, and "panel"
