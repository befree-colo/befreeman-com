# Spec Delta

## ADDED Requirements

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
