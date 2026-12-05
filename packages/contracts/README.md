# Contracts

Shared TypeScript contracts for the desktop workbench. The package is dependency-free so the Electron renderer, main process, local Runtime and remote services can share the same definitions.

The contract separates:

- `Issue` as durable work context.
- `Squad` as a reusable multi-agent assignment for one Issue, with explicit roles and sequential or parallel strategy.
- `SquadRun` as one persisted coordination attempt whose child `Run` records point back through `squadRunId`. It includes per-child statuses, failure details, and a retry count so a queued or running attempt can resume after a restart.
- `Run` as one execution attempt.
- `Evidence` as a sourced observation with coverage and limitations.
- `ContextPackage` as a versioned handoff between Issues.
- `ConnectorCall` as one external tool call.
- `Artifact` and `Verification` as durable outputs and checks.

An Issue may keep its legacy `agentId` for a single assignment and use `agentIds` for multiple bound Agents. Child Runs record their Agent role, order, execution strategy, parent Squad Run, retry count, and failure detail. `SquadRun.summaryOutputEvidenceIds` references the Evidence collected from child Runs, preserving the existing Evidence lineage. Domain events include Squad Run resume, retry, and cancellation transitions.

Context Packages created from a Squad can retain `sourceContextPackageIds`, `conclusionSources`, and `conflictingViews` so a merged conclusion remains traceable to its contributing agent analyses. `conflictReviews` records human decisions and `confidenceHistory` records each confidence adjustment without changing the original Evidence or source packages.

Run `node --experimental-strip-types packages/contracts/src/index.test.ts` on Node 22+ for the lightweight contract assertions.
