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
- **WHEN** a section page's slot arrives without its fragment and the remote then fails to load
- **THEN** the shell shows the unavailable notice in that slot and continues rendering other remotes

#### Scenario: Page data cannot be loaded
- **WHEN** a visitor opens `/timeline` and the career content cannot be fetched
- **THEN** the section's pre-rendered content stays visible with the unavailable notice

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
The site SHALL provide a visitor-toggleable architecture view that visibly outlines each remote's section and labels it with its name, implementing framework, and deployed version, and says when the section is a published summary rather than a mounted remote.

#### Scenario: Visitor enables the architecture view
- **WHEN** a visitor turns on the architecture view
- **THEN** each mounted remote is outlined and labeled with its name, framework, and version from the manifest, and the shell region is labeled as the host

#### Scenario: Architecture view reflects a failed remote
- **WHEN** the architecture view is on and a remote failed to load
- **THEN** that remote's region is labeled as unavailable with the version that was attempted

#### Scenario: Home page summaries
- **WHEN** the architecture view is on at `/`
- **THEN** each of the four sections is outlined and labeled with its remote's name, framework, version, and "summary"

#### Scenario: Summary that failed
- **WHEN** the architecture view is on and a section's summary could not be loaded
- **THEN** that section is labeled as unavailable with the version that was attempted

### Requirement: Content sections are remotes
Every page section that presents career content SHALL be a remote that owns its route prefix and is released independently. The shell SHALL own only the site chrome (header, navigation, footer, contact path, theme, home page hero), routing, the not-found page, the architecture view, the loading and error states of remote slots, and which slots each route shows, in what order. Inside a remote's slot, the shell SHALL render only those loading and error states.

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

### Requirement: Pre-rendered markup comes from the section's remote
Every remote's pre-rendered markup SHALL come from that remote. The shell SHALL NOT supply markup for a remote's section.

#### Scenario: Remote-rendered section changes its markup
- **WHEN** the patents remote changes the markup of its page view and is released
- **THEN** the pre-rendered `/patents` HTML reflects the change without any change to, or release of, the shell

#### Scenario: Achievement detail changes its markup
- **WHEN** the achievements remote changes the markup of its detail page and is released
- **THEN** the pre-rendered HTML of every achievement page reflects the change without any change to, or release of, the shell

### Requirement: Home page composes published summaries
The home page SHALL be composed at runtime from summaries that the achievements, timeline, skills, and patents remotes publish independently, each at the version the manifest names. Showing a summary SHALL NOT require that remote's page code or the career content data. Both SHALL load only when a visitor opens a page or control that needs them.

#### Scenario: Direct visit to the home page
- **WHEN** a visitor opens `/` and scrolls through every section
- **THEN** all four summaries are shown, and the browser requests no remote script and no career content data

#### Scenario: Opening a section
- **WHEN** the visitor then follows a link to `/timeline`
- **THEN** the timeline remote's page code and the career content data are requested, and no other remote's page code is

#### Scenario: One remote publishes a new summary
- **WHEN** a new skills version with a changed summary goes live
- **THEN** the next load of `/` shows the new Skills section, with no release of the shell or the other remotes

#### Scenario: Shared component library is slow or fails
- **WHEN** a visitor opens `/` and the shared component library has not loaded
- **THEN** all four summaries are still shown
