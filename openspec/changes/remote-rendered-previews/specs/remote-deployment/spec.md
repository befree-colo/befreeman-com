# Spec Delta

## MODIFIED Requirements

### Requirement: Manifest-controlled promotion
A released remote version SHALL become live only when the deployment manifest is updated to reference it. Manifest updates SHALL be atomic and SHALL take effect for new page loads without a shell redeploy. A manifest update SHALL be made only once a fragment exists for every view of every remote-rendered remote it references, rendered against the content version it references.

#### Scenario: Promote a new version
- **WHEN** the manifest entry for `skills` is updated from version A to version B
- **THEN** new page loads use version B and no page load ever receives a manifest mixing partial entries

#### Scenario: Fragments cannot be rendered
- **WHEN** a promotion's next manifest needs a patents fragment that cannot be rendered
- **THEN** the manifest is not updated, the previously live versions keep serving, and the failure names the remote, version, content version, and view

### Requirement: Rollback
An operator SHALL be able to roll any remote back to a previously released version in one manifest update, without rebuilding anything.

#### Scenario: Roll back a faulty release
- **WHEN** an operator rolls `achievements` back to its previous version
- **THEN** new page loads render the previous version and the faulty version's artifacts remain stored but unreferenced

#### Scenario: Roll back after a content release
- **WHEN** an operator rolls `patents` back to a version released before the live content bundle
- **THEN** that version's views are rendered against the live content from its stored server-render entry before the manifest changes, without rebuilding the remote
