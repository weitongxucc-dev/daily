# Runtime

The desktop runtime provides `InMemoryRunStore` for isolated tests and `JsonFileRunStore` for the first durable local implementation. Both expose the same `RunStore` interface. `JsonFileIssueStore` keeps Daily Issues locally so the product can run without Plane or another remote service.

The interface is intentionally small so a SQLite-backed store can replace it later:

- `create` is idempotent by `idempotencyKey`.
- `transition` validates the Run state machine.
- `appendEvent` deduplicates Plane Webhook and runtime events by `eventId`.
- `get` returns a detached Run snapshot.
- `JsonFileRunStore` writes an atomic versioned snapshot and restores it after app restart.
- `JsonFileRunStore` preserves Run retry counts and failure details, exposes queued and running Runs through `recoverable`, and makes cancellation and retry events idempotent.
- `SingleAgentRunCoordinator` links a Run, ConnectorCall and Evidence for the first vertical slice.
- `SquadRunCoordinator` creates one child Run per Agent assignment, records the role and order on each child, and executes them sequentially or in parallel through `SingleAgentRunCoordinator`.
- `InMemorySquadRunStore` and `JsonFileSquadRunStore` persist Squad Run state, child Run IDs, and summary Evidence references. `InMemorySquadStore` and `JsonFileSquadStore` persist reusable Issue-to-Agent assignments.
- Squad Run snapshots retain each child status and failure detail. `SquadRunCoordinator.resume` can re-enter queued or running work after restart, `retry` re-queues failed children with an incremented retry count, and `cancel` safely cancels active children. Repeated execution uses the existing idempotency keys and does not invoke completed children again.
- `JsonFileAgentStore` and `JsonFileDeliverableStore` persist the local Agent Registry and Markdown deliverables.
- `ContextPackageBuilder.merge` combines agent Context Packages while preserving source package IDs, conclusion sources, conflicting views, and confidence history.
- `JsonFileContextPackageStore.reviewConflict` applies a human conflict decision, updates the Context Package version and confidence history, and appends a `context.conflict.reviewed` audit record. Legacy version 1 Context Package snapshots are restored with empty optional review collections, so existing Context Packages and Deliverables remain readable.

The coordinator does not call models itself. Tests and future runtimes provide Connector clients to `SingleAgentRunCoordinator`. A completed Squad Run gathers child `outputEvidenceIds` into `summaryOutputEvidenceIds` and links them to an optional parent Run.

Recovery uses the existing version-1 atomic JSON snapshots. Older snapshots without retry or child-status fields are normalized when loaded. A persisted running Squad Run is reported by `recoverable()` and can be passed back to `resume` with the original assignments. Run and Squad Run transitions append deduplicated queued, started, resumed, retrying, failed, completed, and cancelled events to the Run store.

Run `node --experimental-strip-types packages/runtime/src/index.test.ts` on Node 22+ for the lightweight runtime assertions.
