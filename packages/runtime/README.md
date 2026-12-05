# Runtime

The desktop runtime provides `InMemoryRunStore` for isolated tests and `JsonFileRunStore` for the first durable local implementation. Both expose the same `RunStore` interface. `JsonFileIssueStore` keeps Daily Issues locally so the product can run without Plane or another remote service.

The interface is intentionally small so a SQLite-backed store can replace it later:

- `create` is idempotent by `idempotencyKey`.
- `transition` validates the Run state machine.
- `appendEvent` deduplicates Plane Webhook and runtime events by `eventId`.
- `get` returns a detached Run snapshot.
- `JsonFileRunStore` writes an atomic versioned snapshot and restores it after app restart.
- `SingleAgentRunCoordinator` links a Run, ConnectorCall and Evidence for the first vertical slice.
- `SquadRunCoordinator` creates one child Run per Agent assignment, records the role and order on each child, and executes them sequentially or in parallel through `SingleAgentRunCoordinator`.
- `InMemorySquadRunStore` and `JsonFileSquadRunStore` persist Squad Run state, child Run IDs, and summary Evidence references. `InMemorySquadStore` and `JsonFileSquadStore` persist reusable Issue-to-Agent assignments.
- `JsonFileAgentStore` and `JsonFileDeliverableStore` persist the local Agent Registry and Markdown deliverables.
- `ContextPackageBuilder.merge` combines agent Context Packages while preserving source package IDs, conclusion sources, conflicting views, and confidence history.
- `JsonFileContextPackageStore.reviewConflict` applies a human conflict decision, updates the Context Package version and confidence history, and appends a `context.conflict.reviewed` audit record. Legacy version 1 Context Package snapshots are restored with empty optional review collections, so existing Context Packages and Deliverables remain readable.

The coordinator does not call models itself. Tests and future runtimes provide Connector clients to `SingleAgentRunCoordinator`. A completed Squad Run gathers child `outputEvidenceIds` into `summaryOutputEvidenceIds` and links them to an optional parent Run.

Run `node --experimental-strip-types packages/runtime/src/index.test.ts` on Node 22+ for the lightweight runtime assertions.
