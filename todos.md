# Backlog

Honest status of what is left. The original "all done" list in this file was inaccurate: several items shipped as UI prototypes or depend on services that are not configured.

## P0 — make the core loop real

- [ ] **Execution sandbox per project** — container or E2B workspace with the project files mounted.
- [ ] **Agent tools: `run_command`, `install`, `build`, `test`** — with output fed back into the loop.
- [ ] **Preview through a real dev server** — replace the `srcDoc` concatenation so React/TS/npm projects render.
- [ ] **Verify-before-done** — a mission only reports success after the build/tests pass.
- [ ] **Deploy integration** — one hosting provider via API, then custom domains and per-project env/secrets.

## P1 — completeness and trust

- [ ] **Backend for generated apps** — database, auth, storage, functions.
- [ ] **Snapshots and rollback** — implement `projects.createSnapshot` and `projects.rollbackToMission`; write `projectSnapshots`.
- [ ] **Version history in the main flow** — diff and restore per mission, not only in a side panel.
- [ ] **Stripe hardening** — verify webhook signatures, add customer portal, invoices, cancellation.
- [ ] **Auth hardening** — OAuth (Google/GitHub), email verification, password reset, session management.
- [ ] **Real template gallery** — tables, publishing, and install flow instead of hardcoded templates.
- [ ] **Wire the dead components** — `DiffViewer`, `InlineComplete`, `OutlineView`, `SplitEditor`.
- [ ] **Secret storage** — stop writing `.env` values as plaintext project files.

## P2 — differentiation

- [ ] **Verified-build badge** — show the test/build evidence for every mission.
- [ ] **Per-project budgets** — beyond the global plan cap.
- [ ] **PR-per-mission** — branch, commit, PR, preview deploy, review comments.
- [ ] **Teams and collaboration** — organizations, invites, roles, comments, multiplayer editing.
- [ ] **Public showcase** — gallery of generated apps, with remix.
- [ ] **Docs, status page, and error monitoring** for the platform itself.
- [ ] **CLI and API** for programmatic project creation and mission runs.

## Known broken or misleading today

- `RollbackTimeline` buttons call backend functions that do not exist.
- Share links copy `https://preview.codeforge.dev/p/<token>`, which is not hosted; only the backend's `/preview/<token>` works.
- `SettingsPage` and `DashboardPage` are not routed.
- `projectSnapshots` and `gitBranches` have no writers.
- Collaboration is chat + presence, not multiplayer editing.
- "One-click deploy" is ZIP export plus a GitHub Pages link.
- The preview does not run a bundler, so build-based projects cannot be previewed.
- The Stripe webhook parses events without verifying signatures.
