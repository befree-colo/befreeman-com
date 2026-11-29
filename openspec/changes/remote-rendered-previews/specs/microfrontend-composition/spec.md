# Spec Delta

## MODIFIED Requirements

### Requirement: Uniform mount contract
Every remote SHALL expose the same framework-agnostic lifecycle: mount into a host-provided element with a context object, and unmount on request, regardless of the UI framework that implements it.

#### Scenario: Shell mounts a remote into its slot
- **WHEN** the shell routes to a section owned by a remote
- **THEN** the shell invokes the remote's mount with the section's container element and a context containing the current route, the view being mounted (`summary` or `page`), the career content, and the event bus

#### Scenario: Remote cleans up on unmount
- **WHEN** the shell unmounts a remote
- **THEN** the remote removes its DOM, event listeners, and event bus subscriptions, and leaves no global side effects that affect other remotes

### Requirement: Remote failure isolation
A failure to load or run one remote SHALL NOT prevent the shell or other remotes from rendering.

#### Scenario: Remote entry fails to load
- **WHEN** a remote's entry location returns an error or does not respond within the load timeout
- **THEN** the shell keeps that section's pre-rendered content visible, shows an unobtrusive notice that the interactive version is unavailable, and continues rendering other remotes

#### Scenario: Remote throws during mount
- **WHEN** a remote throws an error while mounting
- **THEN** the shell catches it, restores the section's pre-rendered content, and publishes a remote error event identifying the remote and its version

#### Scenario: Slot has no fragment and the remote fails
- **WHEN** a remote-rendered slot arrives without its fragment and the remote then fails to load
- **THEN** the shell shows the unavailable notice in that slot and continues rendering other remotes

### Requirement: Content sections are remotes
Every page section that presents career content SHALL be implemented by a remote that owns its route prefix and is released independently. The shell SHALL own only the site chrome (header, navigation, footer, contact path, theme, and the home page hero introduction), routing, the not-found page, the architecture view, and the choice and order of remote slots on each route. A remote-rendered remote's pre-rendered markup SHALL come from that remote; any other remote's pre-rendered fallback markup is supplied by the shell until that remote is remote-rendered.

#### Scenario: A new content page is added
- **WHEN** a page presenting career content, such as patents, is added to the site
- **THEN** it is served by a remote listed in the deployment manifest, mounted through the uniform mount contract over a pre-rendered slot, and not rendered solely by the shell

#### Scenario: The shell renders a route
- **WHEN** the shell matches any route other than the not-found page
- **THEN** that route's career content appears inside at least one remote slot

#### Scenario: Section headings belong to the remote
- **WHEN** a section shows an eyebrow, heading, or introduction for its content, such as "Patents" and its patent count
- **THEN** the remote renders it, and the pre-rendered fallback places it inside that remote's slot rather than in shell markup around the slot

#### Scenario: Remote-rendered section changes its markup
- **WHEN** the patents remote changes the markup of its page view and is released
- **THEN** the pre-rendered `/patents` HTML reflects the change without any change to, or release of, the shell
