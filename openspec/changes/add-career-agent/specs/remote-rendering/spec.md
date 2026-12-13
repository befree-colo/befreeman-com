## MODIFIED Requirements

### Requirement: Remotes render their own views
Every remote SHALL provide a server-render entry, built from the same components as its client mount. The entry renders each view the remote supports (`summary` for its home page preview, `page` for its own route, `panel` for the site-wide slot) from a content bundle into an HTML fragment. The fragment's markup sits in a declarative shadow root that references the remote's own versioned stylesheet. A release that would make a remote version live without a server-render entry SHALL fail.

#### Scenario: Render the patents page view
- **WHEN** the patents server-render entry renders the `page` view against a content bundle
- **THEN** the fragment contains every patent's title, formatted publication number, and Google Patents link, inside a declarative shadow root that links the patents remote's stylesheet for that version

#### Scenario: Server and client agree
- **WHEN** a remote's view is rendered on the server and also mounted on the client against the same content
- **THEN** both show the same facts in the same order

#### Scenario: Remote version without a server-render entry
- **WHEN** a release would publish, promote, or roll back to a remote version that has no server-render entry
- **THEN** the release fails, naming the remote and its version, and the live manifest is unchanged

#### Scenario: Render the agent panel view
- **WHEN** the agent server-render entry renders the `panel` view
- **THEN** the fragment contains the control that opens the agent, which links to `/ask`, inside a declarative shadow root that links the agent remote's stylesheet for that version

### Requirement: Views declare when they need JavaScript
Each view SHALL declare when its remote's JavaScript loads: `never`, `visible` (when the view's slot enters the viewport), `load` (as soon as the page loads), or `interaction` (when the visitor first activates a control in the view). A `never` view SHALL be fully usable, including its links, without any of that remote's JavaScript. An `interaction` view SHALL be usable as plain links until its JavaScript loads. A `summary` view SHALL be `never`, and a release whose `summary` declares anything else SHALL fail.

#### Scenario: Home page loads no patents JavaScript
- **WHEN** a visitor loads the home page, whose patents preview is a `never` view
- **THEN** the browser requests none of the patents remote's scripts and the preview's links work

#### Scenario: Page view mounts when visible
- **WHEN** a visitor opens `/patents`, whose page view is `visible`
- **THEN** the patents remote's JavaScript loads once the slot is in the viewport and the remote takes over the section

#### Scenario: Summary that asks for JavaScript
- **WHEN** a remote is released with a `summary` view declared `visible`
- **THEN** the release fails, naming the remote and the view, and the live manifest is unchanged

#### Scenario: Panel loads on interaction
- **WHEN** a visitor activates the agent control in the `panel` view, which is declared `interaction`
- **THEN** the agent remote's JavaScript loads, the remote takes over the panel, and the activation opens the panel instead of following the control's link
