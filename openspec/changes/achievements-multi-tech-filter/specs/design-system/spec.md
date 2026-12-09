# Spec Delta

## MODIFIED Requirements

### Requirement: Shared UI components
A shared set of UI components (at least button, card, chip, chip picker, dialog, and theme toggle) SHALL be available to every section, with identical appearance and behavior regardless of the framework hosting them.

#### Scenario: Same component in different remotes
- **WHEN** the shared button is rendered in the Angular, Vue, and React remotes with the same variant and label
- **THEN** the three renderings are visually identical and respond to hover, focus, and activation the same way

#### Scenario: Components ready before remotes mount
- **WHEN** any remote mounts
- **THEN** all shared components are already defined and render without an unstyled or unupgraded state

## ADDED Requirements

### Requirement: Chip picker
The shared chip picker SHALL let a visitor select several options from a list: the options the host chooses shown inline as toggle chips, every option in a "More" panel grouped under headings with a search box, the selection shown as removable chips with a Clear action, and one change event carrying the new selection.

#### Scenario: Inline options
- **WHEN** a host gives the picker its options and names which of them to show inline
- **THEN** those options are shown as toggle chips in the order the host gives, each with its count when the host provides one

#### Scenario: More panel groups options
- **WHEN** a visitor opens the "More" panel
- **THEN** every option is listed under its group heading, in the given order, and a group with no options is not shown

#### Scenario: Search narrows the panel
- **WHEN** a visitor types in the panel's search box
- **THEN** only options whose labels contain the typed text, ignoring case, remain listed, and a message says when none match

#### Scenario: Selecting several options
- **WHEN** a visitor selects one option, then another, in the chips or the panel
- **THEN** both are selected, a change event carries both in the order they were selected, and the panel stays open

#### Scenario: Selection stays visible
- **WHEN** options are selected
- **THEN** each appears as a chip with a remove button in a "Selected" line, including options that are not among the inline chips

#### Scenario: Remove and Clear
- **WHEN** a visitor removes one selected chip, or activates Clear
- **THEN** that option, or every option, is deselected and a change event carries the remaining selection

#### Scenario: Host controls the selection
- **WHEN** the host sets the selection, for example from a URL
- **THEN** the picker shows that selection without firing a change event

### Requirement: Chip picker keyboard and screen-reader behavior
The shared chip picker SHALL be operable by keyboard and screen readers: its controls are native buttons and inputs with accessible names, the "More" button reports whether the panel is open, and focus moves predictably when the panel opens and closes.

#### Scenario: Open the panel
- **WHEN** a keyboard user activates the "More" button
- **THEN** the button reports that the panel is expanded and focus moves to the search box

#### Scenario: Close with Escape
- **WHEN** the panel is open and the visitor presses Escape
- **THEN** the panel closes and focus returns to the "More" button

#### Scenario: Focus stays in the picker after removing
- **WHEN** a keyboard user activates a selected chip's remove button, or Clear
- **THEN** focus moves to the next remove button, or Clear, or, when nothing is left selected, the first inline chip, and never falls back to the start of the page

#### Scenario: Names for counts and remove buttons
- **WHEN** an assistive technology reads an option with a count, or a selected chip's remove button
- **THEN** it hears the label with the count and the host's count noun, singular for a count of one (for example "Vue, 6 achievements" and "Akka, 1 achievement"), and "Remove" followed by the label

#### Scenario: No accessibility violations
- **WHEN** the automated accessibility check runs on the component catalog, including an open picker panel, in light and in dark mode
- **THEN** it reports no violations
