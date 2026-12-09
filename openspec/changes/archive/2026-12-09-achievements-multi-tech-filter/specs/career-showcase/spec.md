# Spec Delta

## MODIFIED Requirements

### Requirement: Achievements and case studies
The site SHALL list achievements with filtering by technology and role, and SHALL provide a detail view per achievement showing its impact statements, metrics, technologies, role, and any linked case study.

#### Scenario: Filter achievements by technology
- **WHEN** a visitor selects one or more technologies
- **THEN** only achievements involving at least one selected technology are listed and the selection is reflected in the URL

#### Scenario: Open achievement detail
- **WHEN** a visitor selects an achievement
- **THEN** its detail view shows its impact statements, metrics, technologies, and a link to its role on the timeline

## ADDED Requirements

### Requirement: Most-used technologies first
The achievements list's technology filter SHALL offer the eight technologies used on the most achievements first, each with the number of achievements that use it, and SHALL offer every other technology used on an achievement through the filter's "More technologies" panel.

#### Scenario: Short list with counts
- **WHEN** a visitor opens the achievements list
- **THEN** at most eight technologies are offered first, ordered by how many achievements use them, each showing that count

#### Scenario: Ties keep the skills list order
- **WHEN** two technologies are used on the same number of achievements
- **THEN** they are ordered as they appear in the skills list

#### Scenario: Unused technologies are not offered
- **WHEN** a skill is not used on any achievement
- **THEN** it is not offered anywhere in the technology filter

### Requirement: Technologies grouped by skill category
The technology filter's "More technologies" panel SHALL list every technology used on an achievement under its skill category, in the skills list's order, each with its achievement count.

#### Scenario: Panel groups by category
- **WHEN** a visitor opens the "More technologies" panel
- **THEN** technologies are listed under their skill category headings in the skills list's order, and a category with no technologies used on an achievement is not shown

### Requirement: Technology selection in the URL
The achievements list SHALL keep the technology selection in the URL as a comma-separated `tech` query value, SHALL accept a single technology in the same parameter, and SHALL ignore technology ids it does not know.

#### Scenario: Several technologies in the URL
- **WHEN** a visitor selects two technologies
- **THEN** the URL is updated in place to `?tech=<first>,<second>` without a new history entry or a page reload

#### Scenario: Existing single-technology links
- **WHEN** a visitor opens `/achievements?tech=<id>`, for example from the skills page
- **THEN** the list is filtered to that technology and it is shown as selected

#### Scenario: Unknown technology id
- **WHEN** the URL names a technology that no achievement uses
- **THEN** that id is not shown as selected and the remaining selection still applies

#### Scenario: Removing the last technology
- **WHEN** a visitor deselects the last selected technology, or clears the technology selection
- **THEN** the `tech` parameter is removed from the URL, and any role filter stays

### Requirement: Clearing every achievement filter
When no achievement matches the filters, the achievements list SHALL offer a "Clear filters" action that removes both the technology selection and the role filter.

#### Scenario: Clear from the empty state
- **WHEN** a visitor activates "Clear filters" in the empty state
- **THEN** the technology selection and the role filter are removed and every achievement is listed

### Requirement: Cards show why they matched
When technologies are selected, each listed achievement card SHALL show the chips for its selected technologies before its other technologies.

#### Scenario: Matched technologies first
- **WHEN** a visitor selects technologies and a card has more technologies than it can show
- **THEN** the card's selected technologies are shown first, in the card's own order, ahead of the "+N more" summary

### Requirement: Result count announced
The achievements list SHALL announce the number of achievements shown to assistive technology whenever the filters change.

#### Scenario: Selection changes
- **WHEN** the technology selection or the role filter changes
- **THEN** the "Showing N of M achievements" count updates and is announced politely
