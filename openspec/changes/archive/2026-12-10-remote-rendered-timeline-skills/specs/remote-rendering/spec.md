# Spec Delta

## ADDED Requirements

### Requirement: Shared elements in server-rendered views
A server-rendered view MAY use the shared `bf-*` elements. Until the shared component library defines them, the view's content SHALL be readable and laid out close to its defined form, so that the elements upgrading does not shift the layout beyond the Core Web Vitals "good" CLS threshold.

#### Scenario: Timeline page before the shared library loads
- **WHEN** `/timeline` is shown from its server-rendered fragment and the shared library has not yet defined `bf-card`
- **THEN** each role's dates, title, company, and summary are visible inside a card-like box

#### Scenario: Shared library defines the elements
- **WHEN** the shared library loads and defines the elements used in a server-rendered view
- **THEN** they upgrade in place and cumulative layout shift stays at or below 0.1

#### Scenario: No JavaScript at all
- **WHEN** a client without JavaScript requests a page whose fragment uses `bf-*` elements
- **THEN** the content inside those elements is in the HTML response and readable
