# remote-rendering Specification

## Purpose
Lets each remote render its own views to HTML on the server, so pages carry remote-owned, crawlable markup that stays in step with the live content and loads remote JavaScript only when a view needs it.

## Requirements

### Requirement: Remotes render their own views
Every remote SHALL provide a server-render entry, built from the same components as its client mount. The entry renders each view the remote supports (`summary` for its home page preview, `page` for its own route) from a content bundle into an HTML fragment. The fragment's markup sits in a declarative shadow root that references the remote's own versioned stylesheet. A release that would make a remote version live without a server-render entry SHALL fail.

#### Scenario: Render the patents page view
- **WHEN** the patents server-render entry renders the `page` view against a content bundle
- **THEN** the fragment contains every patent's title, formatted publication number, and Google Patents link, inside a declarative shadow root that links the patents remote's stylesheet for that version

#### Scenario: Server and client agree
- **WHEN** a remote's view is rendered on the server and also mounted on the client against the same content
- **THEN** both show the same facts in the same order

#### Scenario: Remote version without a server-render entry
- **WHEN** a release would publish, promote, or roll back to a remote version that has no server-render entry
- **THEN** the release fails, naming the remote and its version, and the live manifest is unchanged

### Requirement: Views declare when they need JavaScript
Each view SHALL declare when its remote's JavaScript loads: `never`, `visible` (when the view's slot enters the viewport), or `load` (as soon as the page loads). A `never` view SHALL be fully usable, including its links, without any of that remote's JavaScript. A `summary` view SHALL be `never`, and a release whose `summary` declares anything else SHALL fail.

#### Scenario: Home page loads no patents JavaScript
- **WHEN** a visitor loads the home page, whose patents preview is a `never` view
- **THEN** the browser requests none of the patents remote's scripts and the preview's links work

#### Scenario: Page view mounts when visible
- **WHEN** a visitor opens `/patents`, whose page view is `visible`
- **THEN** the patents remote's JavaScript loads once the slot is in the viewport and the remote takes over the section

#### Scenario: Summary that asks for JavaScript
- **WHEN** a remote is released with a `summary` view declared `visible`
- **THEN** the release fails, naming the remote and the view, and the live manifest is unchanged

### Requirement: Fragments follow the live content
A fragment SHALL exist for every view of every live remote, rendered from that remote version and the content version in the live manifest. A page SHALL never pair a fragment with a remote version or content version other than the ones the manifest it was served under names.

#### Scenario: Content release
- **WHEN** a new content bundle is promoted
- **THEN** every live remote's views are rendered against it before the manifest changes, and the next page load shows the new content in those fragments

#### Scenario: Remote release
- **WHEN** a new patents version is published while content version C is live
- **THEN** its views are rendered against C before it can be previewed or promoted

### Requirement: Pages are served with remote fragments
For a page request, the site SHALL fill each remote slot on the route with that remote's fragment for the slot's view, chosen from the manifest that applies to the request (the live manifest, or the live manifest with a valid signed preview applied), and SHALL preload the stylesheet each fragment references.

#### Scenario: Signed preview of a candidate version
- **WHEN** a page is requested with a valid signed preview for `patents@B`
- **THEN** the patents slots are filled with `patents@B`'s fragments, and other visitors still receive the live version's fragments

#### Scenario: New version goes live
- **WHEN** the manifest is updated to point `patents` at a new version
- **THEN** the next page load receives the new version's fragments, without a shell rebuild or redeploy

### Requirement: Remotes replace their server markup
When a view needs JavaScript, the shell SHALL mount the remote inside the view's existing shadow root and replace the server-rendered markup in a single frame, without changing the facts shown.

#### Scenario: Patents page takes over
- **WHEN** the patents remote mounts on `/patents`
- **THEN** the server-rendered patents list is replaced by the live one in one frame, the same patents are shown, and cumulative layout shift stays at or below 0.1

### Requirement: In-app navigation uses the same fragments
When a visitor navigates within the site without a full page load, the shell SHALL insert the destination's fragments from the site's own origin before applying each view's JavaScript policy, so a `never` view stays free of remote JavaScript.

#### Scenario: Navigate back to the home page
- **WHEN** a visitor navigates from `/patents` to `/` without a full page load
- **THEN** the home page's patents preview is the server-rendered fragment and the patents remote is not mounted for it

### Requirement: Missing fragments degrade to client rendering
If a fragment that the manifest calls for cannot be found, the site SHALL still serve the page and SHALL record the miss with the remote, version, content version, view, and any sub-page. For a `page` view, the shell SHALL mount that remote client-side regardless of the view's JavaScript policy. For a `summary` view, the shell SHALL fetch the fragment itself and show the section's error if that fails.

#### Scenario: Fragment missing from storage
- **WHEN** `/patents` is requested and the patents `page` fragment for the live versions is absent
- **THEN** the page is served with that slot empty, the miss is logged with `patents`, its version, the content version, and `page`, and the shell mounts the patents remote into the slot

#### Scenario: Summary missing from storage
- **WHEN** `/` is requested and the patents `summary` fragment for the live versions is absent
- **THEN** the page is served with that slot empty, the miss is logged, and the Patents section shows its error without the patents remote being mounted

#### Scenario: Sub-page fragment missing from storage
- **WHEN** `/achievements/<id>` is requested and its fragment for the live versions is absent
- **THEN** the page is served with that slot empty, the miss is logged with the achievement's id, and the shell mounts the achievements remote, which shows that achievement

#### Scenario: Sub-page that does not exist
- **WHEN** a visitor opens `/achievements/<id>` for an id that is not in the content
- **THEN** the achievements remote mounts and shows its "Achievement not found" message with a link to all achievements
- **AND** the shell does not report a remote failure

### Requirement: Shared elements in server-rendered views
A server-rendered view MAY use the shared `bf-*` elements. Until the shared component library defines them, the view's content SHALL be readable and laid out close to its defined form, so that the elements upgrading does not shift the layout beyond the Core Web Vitals "good" CLS threshold.

#### Scenario: Timeline page before the shared library loads
- **WHEN** `/timeline` is shown from its server-rendered fragment and the shared library has not yet defined `bf-card`
- **THEN** each role's dates, title, company, and summary are visible inside a card-like box

#### Scenario: Shared library defines the elements
- **WHEN** the shared library loads and defines the elements used in a server-rendered view
- **THEN** they upgrade in place and cumulative layout shift stays at or below 0.1

#### Scenario: No JavaScript at all
- **WHEN** a client without JavaScript requests a page whose fragment uses `bf-*` elements
- **THEN** the content inside those elements is in the HTML response and readable

### Requirement: Sub-pages have their own fragments
A remote that owns sub-pages under its route prefix SHALL declare which sub-pages exist for a given content bundle, and each SHALL have its own `page` fragment. Sub-page fragments follow the same rules as any other fragment: they match the remote and content versions in the manifest, and exist before the manifest changes.

#### Scenario: Direct visit to a sub-page
- **WHEN** a client requests `/achievements/<id>` for an achievement in the live content
- **THEN** the achievements slot is filled with that achievement's fragment, not the list's

#### Scenario: In-app navigation to a sub-page
- **WHEN** a visitor navigates from `/achievements` to `/achievements/<id>` without a full page load
- **THEN** the shell inserts that achievement's fragment before the remote takes over

#### Scenario: Content release
- **WHEN** a content bundle that edits an achievement is promoted
- **THEN** every achievement's fragment is rendered against it before the manifest changes, and the next load of that achievement's page shows the edit

#### Scenario: Sub-page cannot be rendered
- **WHEN** any sub-page fails to render during a release
- **THEN** the release fails, naming the remote, its version, the content version and the sub-page, and the live manifest is unchanged

#### Scenario: Remote without sub-pages
- **WHEN** a remote declares no sub-pages
- **THEN** it keeps one fragment per view, at the same address as before

### Requirement: Server-rendered views work before their JavaScript
Every link a view offers SHALL be a real link in its server-rendered HTML, including where the mounted view uses a shared element that becomes a link only once it is defined. A control that cannot work without JavaScript SHALL NOT appear usable in the server-rendered HTML, and its space SHALL be reserved.

#### Scenario: Achievement cards without JavaScript
- **WHEN** a client without JavaScript requests `/achievements`
- **THEN** each achievement's title is a link to `/achievements/<id>` in the HTML response

#### Scenario: Achievement filters before the remote mounts
- **WHEN** `/achievements` is shown from its server-rendered fragment
- **THEN** no technology or role filter is visible or focusable, and the space they will occupy is reserved above the list

#### Scenario: Remote takes over
- **WHEN** the achievements remote mounts on `/achievements`
- **THEN** the filters appear in the reserved space and cumulative layout shift stays at or below 0.1

### Requirement: Placeholders while a view loads
While a remote slot waits for its view's HTML, the shell SHALL show a placeholder that reserves about the space the view will take, SHALL expose the loading state to assistive technology, and SHALL replace the placeholder when the view is ready to show styled. The placeholder SHALL NOT animate when the visitor prefers reduced motion, and SHALL NOT appear when nothing can replace it, such as when JavaScript is off.

#### Scenario: Slow summary on in-app navigation
- **WHEN** a visitor navigates to `/` without a full page load and the timeline summary takes two seconds to arrive
- **THEN** the Timeline section shows a placeholder until it arrives, the other sections appear as soon as they are ready, and cumulative layout shift stays at or below 0.1

#### Scenario: Summary already in the page
- **WHEN** a visitor opens `/` directly and the response contains every summary
- **THEN** no placeholder is shown

#### Scenario: No JavaScript
- **WHEN** a client without JavaScript receives a page with an empty slot
- **THEN** no placeholder is shown in that slot

### Requirement: Failed summaries show an error
If a `summary` fragment cannot be loaded, the shell SHALL show an error in that section that names the section, offers to try again, and links to the section's page. It SHALL record the failure with the remote and its version, and SHALL NOT load the remote's JavaScript in its place.

#### Scenario: One summary fails
- **WHEN** the achievements summary is missing from the response and cannot be fetched
- **THEN** the Achievements section says it couldn't be loaded, with a "Try again" button and a link to `/achievements`
- **AND** the other sections show their summaries, and no remote script is requested

#### Scenario: Retry succeeds
- **WHEN** the visitor chooses "Try again" and the summary can now be fetched
- **THEN** the summary replaces the error, and keyboard focus moves to that section

#### Scenario: Retry fails
- **WHEN** the visitor chooses "Try again" and the summary still cannot be fetched
- **THEN** the error is shown again and can be retried
