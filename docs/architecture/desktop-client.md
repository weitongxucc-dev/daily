# Desktop Client Architecture

## Product boundary

The desktop application is the primary product. Daily owns the local workspace, Issues, Agent Runs, Evidence, Context Packages, Decisions and delivery lineage. Plane is an optional connector for teams that want to import, synchronize or write back existing Work Items.

## Process boundary

```text
Renderer
  UI, navigation, Issue, Evidence and Deliverable views

Main process
  IPC, navigation allowlist, path authorization, sync and process supervision

Local runtime
  REA, MCP, Git, tests and local Agent execution

Optional integrations
  Plane API and Webhooks, GitHub, domain service and customer Runtime
```

The renderer does not access credentials, arbitrary paths or child processes. The main process checks the sender, target, authorized project path and requested action before forwarding a request.

## First vertical slice

```text
Daily Issue
→ Agent Run
→ MCP / REA Evidence
→ Context Package
→ Implementation Issue
→ GitHub branch and PR
→ CI / Test Verification
→ Optional external writeback
```

## V0 user interface

- Project Overview
- Issue Workspace
- Evidence Viewer
- Agent Run Drawer
- Deliverable Preview
- Expandable Run Console

The main window uses a three-column layout. The left column contains workspace navigation. The center column shows the active object. The right drawer shows context, assignment, approvals and Run status. The bottom console shows Terminal, REA, Git and test output for software work, and transcript and citation output for consulting work.

## Implementation rules

- Define object and event schemas before real integrations.
- Use idempotency keys for Run creation and webhook handling.
- Store Evidence with source references, digests, coverage, limitations and unknowns.
- Persist local events while optional integrations or a Runtime are unavailable.
- Keep third-party provider adapters outside the domain model.
- Add real credentials only after mock flows and state transitions are tested.
