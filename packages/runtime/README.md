# Runtime

The desktop runtime provides `InMemoryRunStore` for isolated tests and `JsonFileRunStore` for the first durable local implementation. Both expose the same `RunStore` interface. `JsonFileIssueStore` keeps Daily Issues locally so the product can run without Plane or another remote service.

The interface is intentionally small so a SQLite-backed store can replace it later:

- `create` is idempotent by `idempotencyKey`.
- `transition` validates the Run state machine.
- `appendEvent` deduplicates Plane Webhook and runtime events by `eventId`.
- `get` returns a detached Run snapshot.
- `JsonFileRunStore` writes an atomic versioned snapshot and restores it after app restart.
- `SingleAgentRunCoordinator` links a Run, ConnectorCall and Evidence for the first vertical slice.
- `JsonFileAgentStore` and `JsonFileDeliverableStore` persist the local Agent Registry and Markdown deliverables.

Run `node --experimental-strip-types packages/runtime/src/index.test.ts` on Node 22+ for the lightweight runtime assertions.
