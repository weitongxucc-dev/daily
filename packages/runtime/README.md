# Runtime

The first desktop prototype uses `InMemoryRunStore` to model durable Run state, idempotent creation, status transitions and an event log without adding a database dependency.

The interface is intentionally small so a SQLite-backed store can replace it later:

- `create` is idempotent by `idempotencyKey`.
- `transition` validates the Run state machine.
- `appendEvent` deduplicates Plane Webhook and runtime events by `eventId`.
- `get` returns a detached Run snapshot.

Run `node --experimental-strip-types packages/runtime/src/index.test.ts` on Node 22+ for the lightweight runtime assertions.
