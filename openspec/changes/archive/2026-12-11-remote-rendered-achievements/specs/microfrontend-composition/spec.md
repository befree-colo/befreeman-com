# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
Every page section that presents career content SHALL be implemented by a remote that owns its route prefix and is released independently. The shell SHALL own only the site chrome (header, navigation, footer, contact path, theme, and the home page hero introduction), routing, the not-found page, the architecture view, the loading and error states of remote slots, and the choice and order of remote slots on each route.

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
Every remote's pre-rendered markup SHALL come from that remote. The shell SHALL NOT supply markup for a remote's section.

#### Scenario: Remote-rendered section changes its markup
- **WHEN** the patents remote changes the markup of its page view and is released
- **THEN** the pre-rendered `/patents` HTML reflects the change without any change to, or release of, the shell

#### Scenario: Achievement detail changes its markup
- **WHEN** the achievements remote changes the markup of its detail page and is released
- **THEN** the pre-rendered HTML of every achievement page reflects the change without any change to, or release of, the shell
