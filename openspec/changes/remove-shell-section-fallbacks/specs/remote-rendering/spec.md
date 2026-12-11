## MODIFIED Requirements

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

### Requirement: Fragments follow the live content
A fragment SHALL exist for every view of every live remote, rendered from that remote version and the content version in the live manifest. A page SHALL never pair a fragment with a remote version or content version other than the ones the manifest it was served under names.

#### Scenario: Content release
- **WHEN** a new content bundle is promoted
- **THEN** every live remote's views are rendered against it before the manifest changes, and the next page load shows the new content in those fragments

#### Scenario: Remote release
- **WHEN** a new patents version is published while content version C is live
- **THEN** its views are rendered against C before it can be previewed or promoted
