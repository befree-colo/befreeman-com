# career-showcase Specification

## Purpose

Defines the visitor-facing experience of befreeman.com: how Brian's profile, achievements, career timeline, and skills are presented, along with the motion, responsiveness, and accessibility standards every section must meet.

## Requirements

### Requirement: Hero introduction
The home page SHALL open with a hero section showing Brian's name, professional headline, a short value statement, and calls to action for viewing achievements and making contact.

#### Scenario: First visit to the home page
- **WHEN** a visitor opens `/`
- **THEN** the hero displays the name, headline, and value statement from the profile content, plus achievement and contact calls to action

### Requirement: Achievements and case studies
The site SHALL list achievements with filtering by technology and role, and SHALL provide a detail view per achievement showing its impact statements, metrics, technologies, role, and any linked case study.

#### Scenario: Filter achievements by technology
- **WHEN** a visitor selects one or more technologies
- **THEN** only achievements involving at least one selected technology are listed and the selection is reflected in the URL

#### Scenario: Open achievement detail
- **WHEN** a visitor selects an achievement
- **THEN** its detail view shows its impact statements, metrics, technologies, and a link to its role on the timeline

### Requirement: Interactive career timeline
The site SHALL present roles chronologically in an interactive timeline where each role can be expanded to show its responsibilities and linked achievements.

#### Scenario: Expand a role
- **WHEN** a visitor expands a role on the timeline
- **THEN** the role's responsibilities and linked achievements are shown, each achievement linking to its detail view

### Requirement: Skills radar
The site SHALL visualize skills grouped by category with relative proficiency, and selecting a skill SHALL reveal the achievements that demonstrate it.

#### Scenario: Select a skill
- **WHEN** a visitor selects a skill in the radar
- **THEN** the achievements demonstrating that skill are listed with links to their detail views

### Requirement: Contact path
Every page SHALL offer a visible way to contact Brian that does not expose his email address as plain text in the page source.

#### Scenario: Visitor wants to get in touch
- **WHEN** a visitor activates the contact call to action
- **THEN** they are given contact options (such as LinkedIn and an obfuscated or form-based email path) and the raw email address does not appear in the HTML

### Requirement: Reduced motion support
Animations and motion effects SHALL be disabled or replaced with non-motion equivalents when the visitor's system requests reduced motion.

#### Scenario: Visitor prefers reduced motion
- **WHEN** the visitor's operating system has reduced motion enabled
- **THEN** no section plays parallax, auto-animating, or large-movement transitions, and all content remains reachable

### Requirement: Accessibility baseline
All pages SHALL meet WCAG 2.2 AA, including full keyboard operability of interactive visualizations and text alternatives for the timeline and skills radar.

#### Scenario: Keyboard-only navigation of the skills radar
- **WHEN** a keyboard-only visitor tabs into the skills radar
- **THEN** they can move between skills, select one, and reach its demonstrating achievements without a pointer

#### Scenario: Automated accessibility audit
- **WHEN** the automated accessibility check runs against each page
- **THEN** it reports no WCAG 2.2 AA violations

### Requirement: Responsive layout
Every section SHALL be usable from 320px viewport width up to large desktop displays, with no horizontal page scrolling.

#### Scenario: Phone-width viewport
- **WHEN** the site is viewed at 375px width
- **THEN** all sections reflow to a single column with no horizontal page scroll and all controls remain operable

### Requirement: Patents page
The site SHALL provide a Patents page at `/patents`, reachable from the site navigation, that lists every patent newest first. Each entry SHALL show the patent's title, its formatted publication number, its issue date, its assignee, and its summary, and SHALL link to that patent's Google Patents page.

#### Scenario: Visitor opens the Patents page
- **WHEN** a visitor selects "Patents" in the site navigation
- **THEN** `/patents` lists every patent from the content, newest issue date first, and states how many patents there are

#### Scenario: Patent entry links to its public record
- **WHEN** the Patents page shows the patent `US12530268B2`
- **THEN** the entry displays the number as `US 12,530,268 B2` and links to `https://patents.google.com/patent/US12530268B2/en`, opening in a new tab with an accessible name that includes the patent title

#### Scenario: Patent invented in a known role
- **WHEN** a patent references the role it was invented in
- **THEN** its entry links to that role on the career timeline

### Requirement: Patents preview on the home page
The home page SHALL include a Patents section after the skills section that states how many patents there are, shows the three most recently issued with their title, formatted publication number, and issue date, and links to the Patents page. The section, including its heading, SHALL be rendered by the patents remote.

#### Scenario: Visitor scrolls the home page
- **WHEN** a visitor reaches the Patents section on `/`
- **THEN** it shows the patent count, the three newest patents with title, number, and issue date, and a link to `/patents`

#### Scenario: Fewer than three patents
- **WHEN** the content has two patents
- **THEN** the section shows both and the count reads two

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

### Requirement: Timeline preview on the home page
The home page SHALL include a Timeline section that shows the three most recent roles, each with its dates, title, company, and summary, and links to the Timeline page. The section, including its heading and introduction, SHALL be rendered by the timeline remote and SHALL work without JavaScript.

#### Scenario: Visitor scrolls the home page
- **WHEN** a visitor reaches the Timeline section on `/`
- **THEN** it shows the three most recent roles, newest first, with their dates, title, company, and summary, and a link to `/timeline`

#### Scenario: Fewer than three roles
- **WHEN** the content has two roles
- **THEN** the section shows both

#### Scenario: Interactive timeline stays on its page
- **WHEN** a visitor follows the section's link to `/timeline`
- **THEN** every role is shown in the interactive timeline, and each can be expanded to show its responsibilities and linked achievements

### Requirement: Skills preview on the home page
The home page SHALL include a Skills section that lists each skill category with its most-used skills, each showing its proficiency, and links to the Skills page. A skill's use is the number of achievements that demonstrate it. The section, including its heading and introduction, SHALL be rendered by the skills remote and SHALL work without JavaScript.

#### Scenario: Visitor scrolls the home page
- **WHEN** a visitor reaches the Skills section on `/`
- **THEN** each skill category is shown with at most six of its skills, the ones used on the most achievements first, each with its proficiency, and a link to `/skills`

#### Scenario: Category with more skills than shown
- **WHEN** a category has more skills than the preview shows
- **THEN** the category says how many more skills it has

#### Scenario: Radar stays on its page
- **WHEN** a visitor follows the section's link to `/skills`
- **THEN** the interactive radar is shown, and selecting a skill lists the achievements that demonstrate it

### Requirement: Achievements preview on the home page
The home page SHALL include an Achievements section that shows the featured achievements, each with its title, role, company, summary, and main technologies, and links to the Achievements page. The section, including its heading, introduction, and "See all achievements" link, SHALL be rendered by the achievements remote and SHALL work without JavaScript.

#### Scenario: Visitor scrolls the home page
- **WHEN** a visitor reaches the Achievements section on `/`
- **THEN** it shows every featured achievement, each linking to `/achievements/<id>`, and a link to `/achievements`

#### Scenario: Achievement with many technologies
- **WHEN** a featured achievement uses more technologies than its card shows
- **THEN** the card says how many more there are

#### Scenario: Filters stay on the achievements page
- **WHEN** a visitor follows the section's link to `/achievements`
- **THEN** every achievement is listed with the technology and role filters
