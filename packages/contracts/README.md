# Contracts

Shared TypeScript contracts for the desktop workbench. The package is dependency-free so the Electron renderer, main process, local Runtime and remote services can share the same definitions.

The contract separates:

- `Issue` as durable work context.
- `Run` as one execution attempt.
- `Evidence` as a sourced observation with coverage and limitations.
- `ContextPackage` as a versioned handoff between Issues.
- `ConnectorCall` as one external tool call.
- `Artifact` and `Verification` as durable outputs and checks.

Run `node --experimental-strip-types packages/contracts/src/index.test.ts` on Node 22+ for the lightweight contract assertions.
