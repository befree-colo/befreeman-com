# remote-rendering Specification

## Purpose
Lets each remote render its own views to HTML on the server, so pages carry remote-owned, crawlable markup that stays in step with the live content and loads remote JavaScript only when a view needs it.

## Requirements

### Requirement: Remotes render their own views
A remote-rendered remote SHALL provide a server-render entry, built from the same components as its client mount. The entry renders each view the remote supports (`summary` for its home page preview, `page` for its own route) from a content bundle into an HTML fragment. The fragment's markup sits in a declarative shadow root that references the remote's own versioned stylesheet.

#### Scenario: Render the patents page view
- **WHEN** the patents server-render entry renders the `page` view against a content bundle
- **THEN** the fragment contains every patent's title, formatted publication number, and Google Patents link, inside a declarative shadow root that links the patents remote's stylesheet for that version

#### Scenario: Server and client agree
- **WHEN** a remote's view is rendered on the server and also mounted on the client against the same content
- **THEN** both show the same facts in the same order

### Requirement: Views declare when they need JavaScript
Each view SHALL declare when its remote's JavaScript loads: `never`, `visible` (when the view's slot enters the viewport), or `load` (as soon as the page loads). A `never` view SHALL be fully usable, including its links, without any of that remote's JavaScript.

#### Scenario: Home page loads no patents JavaScript
- **WHEN** a visitor loads the home page, whose patents preview is a `never` view
- **THEN** the browser requests none of the patents remote's scripts and the preview's links work

#### Scenario: Page view mounts when visible
- **WHEN** a visitor opens `/patents`, whose page view is `visible`
- **THEN** the patents remote's JavaScript loads once the slot is in the viewport and the remote takes over the section

### Requirement: Fragments follow the live content
A fragment SHALL exist for every view of every live remote-rendered remote, rendered from that remote version and the content version in the live manifest. A page SHALL never pair a fragment with a remote version or content version other than the ones the manifest it was served under names.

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
If a fragment that the manifest calls for cannot be found, the site SHALL still serve the page, SHALL record the miss with the remote, version, content version, and view, and the shell SHALL mount that remote client-side regardless of the view's JavaScript policy.

#### Scenario: Fragment missing from storage
- **WHEN** a page is requested and the patents `summary` fragment for the live versions is absent
- **THEN** the page is served with that slot empty, the miss is logged with `patents`, its version, the content version, and `summary`, and the shell mounts the patents remote into the slot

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
