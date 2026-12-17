## MODIFIED Requirements

### Requirement: Same-origin delivery
The shell, remotes, shared UI component library, content bundle, and manifest SHALL be served from the site's own origin so the content security policy can limit script sources to that origin. The one exception SHALL be the human-verification challenge's script and frame, which the content security policy SHALL allow from that service's origin only, and which SHALL load only after a visitor opens the career agent.

#### Scenario: Content security policy enforced
- **WHEN** the site is loaded in a browser
- **THEN** the response's content security policy allows scripts only from the site's own origin and the human-verification service's origin, and all remotes load and mount successfully under it

#### Scenario: Pages that never open the agent
- **WHEN** a visitor loads any page and never opens the career agent
- **THEN** the browser requests nothing from the human-verification service
