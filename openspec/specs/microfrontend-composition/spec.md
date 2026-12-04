# microfrontend-composition Specification

## Purpose

Defines how the shell application discovers, loads, mounts, isolates, and reveals independently built remote frontends so that they behave as a single cohesive website.

## Requirements

### Requirement: Runtime remote discovery
The shell SHALL determine which remotes to load, and from which versioned location, by reading a deployment manifest at runtime rather than from locations fixed at build time.

#### Scenario: Shell loads remotes listed in the manifest
- **WHEN** a visitor opens the site and the manifest lists remotes `achievements`, `timeline`, and `skills` with versioned entry locations
- **THEN** the shell loads each remote from the entry location given in the manifest

#### Scenario: New remote version is picked up without redeploying the shell
- **GIVEN** the shell is deployed and unchanged
- **WHEN** the manifest is updated to point `timeline` at a newer version
- **THEN** the next page load renders the newer `timeline` version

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

### Requirement: Framework coexistence
The composed page SHALL run remotes implemented in different UI frameworks at the same time without conflicts in global state, styling, or change detection.

#### Scenario: All three remotes active on one page
- **WHEN** the achievements, timeline, and skills remotes are all mounted on the same page
- **THEN** each remains interactive and styles from one remote do not alter the rendering of another

#### Scenario: Navigating between remotes built in different frameworks
- **WHEN** a visitor navigates from the skills page (React) to the patents page (Svelte) and back without a full page load
- **THEN** each remote mounts on arrival and unmounts on departure, leaving no DOM, listeners, or styles behind that alter the other

#### Scenario: Svelte remote in the architecture view
- **WHEN** the architecture view is on while the patents remote is mounted
- **THEN** its region is labeled with the name `patents`, the framework `svelte`, and its version from the manifest

### Requirement: Shell-owned routing
The shell SHALL own top-level URL routing, assign each top-level path prefix to exactly one remote, and give the owning remote the remainder of the path.

#### Scenario: Deep link to an achievement
- **WHEN** a visitor opens `/achievements/<achievement-id>` directly
- **THEN** the shell mounts the achievements remote with sub-route `<achievement-id>` and the remote displays that achievement

#### Scenario: Unknown route
- **WHEN** a visitor opens a path that no remote or shell page owns
- **THEN** the shell renders a not-found page with navigation back to the home page

### Requirement: Architecture view
The site SHALL provide a visitor-toggleable architecture view that visibly outlines each mounted remote and labels it with its name, implementing framework, and deployed version.

#### Scenario: Visitor enables the architecture view
- **WHEN** a visitor turns on the architecture view
- **THEN** each mounted remote is outlined and labeled with its name, framework, and version from the manifest, and the shell region is labeled as the host

#### Scenario: Architecture view reflects a failed remote
- **WHEN** the architecture view is on and a remote failed to load
- **THEN** that remote's region is labeled as unavailable with the version that was attempted

### Requirement: Content sections are remotes
Every page section that presents career content SHALL be implemented by a remote that owns its route prefix and is released independently. The shell SHALL own only the site chrome (header, navigation, footer, contact path, theme, and the home page hero introduction), routing, the not-found page, the architecture view, and the choice and order of remote slots on each route.

#### Scenario: A new content page is added
- **WHEN** a page presenting career content, such as patents, is added to the site
- **THEN** it is served by a remote listed in the deployment manifest, mounted through the uniform mount contract over a pre-rendered slot, and not rendered solely by the shell

#### Scenario: The shell renders a route
- **WHEN** the shell matches any route other than the not-found page
- **THEN** that route's career content appears inside at least one remote slot

#### Scenario: Section headings belong to the remote
- **WHEN** a section shows an eyebrow, heading, or introduction for its content, such as "Patents" and its patent count
- **THEN** the remote renders it, and the pre-rendered fallback places it inside that remote's slot rather than in shell markup around the slot

### Requirement: Pre-rendered markup comes from the section's remote
A remote-rendered remote's pre-rendered markup SHALL come from that remote. Any other remote's pre-rendered fallback markup is supplied by the shell until that remote is remote-rendered.

#### Scenario: Remote-rendered section changes its markup
- **WHEN** the patents remote changes the markup of its page view and is released
- **THEN** the pre-rendered `/patents` HTML reflects the change without any change to, or release of, the shell
