import { existsSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { ConnectorContext } from "../../connectors/src/contracts.ts";
import type { Id, JsonValue } from "../../contracts/src/index.ts";
import { writeJsonAtomic } from "./json-file.ts";
import { credentialValues, hasRedactedCredential, redactJson, toJsonValue } from "./redaction.ts";

export type PendingExecutionContext = Omit<ConnectorContext, "runId">;

export interface PendingExecutionPayload {
  input: JsonValue;
  context: PendingExecutionContext;
}

export interface PendingExecution extends PendingExecutionPayload {
  runId: Id;
  connectorId: string;
  capability: string;
  agentId?: Id;
  /** The persisted summary cannot be used to invoke the connector. */
  requiresRecovery?: true;
}

export type PendingExecutionResolver = (summary: Readonly<PendingExecution>) => PendingExecutionPayload | undefined;

export interface PendingExecutionStore {
  /** Store a redacted summary and retain the original payload only in memory. */
  save(execution: PendingExecution): PendingExecution;
  get(runId: Id): PendingExecution | undefined;
  list(): readonly PendingExecution[];
  delete(runId: Id): boolean;
  getPayload?(runId: Id): PendingExecutionPayload | undefined;
}

function clonePayload(execution: PendingExecutionPayload): PendingExecutionPayload {
  const { signal: _signal, ...context } = execution.context;
  return { input: toJsonValue(execution.input), context: toJsonValue(context) as unknown as PendingExecutionContext };
}

export function summarizePendingPayload(execution: PendingExecutionPayload): PendingExecutionPayload {
  const payload = clonePayload(execution);
  const input = payload.input;
  const context = toJsonValue(payload.context);
  const credentials = credentialValues([input, context]);
  return { input: redactJson(input, credentials), context: redactJson(context, credentials) as unknown as PendingExecutionContext };
}

function summarizeExecution(execution: PendingExecution, payload: PendingExecutionPayload): PendingExecution {
  const summary = summarizePendingPayload(payload);
  const stored = { ...execution, ...summary };
  if (execution.requiresRecovery || hasRedactedCredential(toJsonValue(payload)) || !isDeepStrictEqual(payload, summary)) {
    stored.requiresRecovery = true;
  }
  return stored;
}

export class InMemoryPendingExecutionStore implements PendingExecutionStore {
  private readonly executions = new Map<Id, PendingExecution>();
  private readonly payloads = new Map<Id, PendingExecutionPayload>();

  save(execution: PendingExecution): PendingExecution {
    const payload = clonePayload(execution);
    const stored = summarizeExecution(execution, payload);
    this.executions.set(stored.runId, stored);
    if (stored.requiresRecovery && !execution.requiresRecovery) this.payloads.set(stored.runId, payload);
    else this.payloads.delete(stored.runId);
    return structuredClone(stored);
  }

  get(runId: Id): PendingExecution | undefined {
    return structuredClone(this.executions.get(runId));
  }

  getPayload(runId: Id): PendingExecutionPayload | undefined {
    return structuredClone(this.payloads.get(runId));
  }

  list(): readonly PendingExecution[] {
    return [...this.executions.values()].map((execution) => structuredClone(execution));
  }

  delete(runId: Id): boolean {
    this.payloads.delete(runId);
    return this.executions.delete(runId);
  }
}

/** Durable summaries with sensitive payloads retained only by this process. */
export class JsonFilePendingExecutionStore implements PendingExecutionStore {
  private readonly memory = new InMemoryPendingExecutionStore();
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    if (!existsSync(filePath)) return;
    const snapshot = JSON.parse(readFileSync(filePath, "utf8"));
    if (snapshot.version !== 1 || !Array.isArray(snapshot.executions)) {
      throw new Error(`Unsupported Pending Execution snapshot: ${filePath}`);
    }
    for (const execution of snapshot.executions as PendingExecution[]) {
      // Old snapshots may contain credentials. Replace the file before exposing
      // those records and require an authorized payload to resume them.
      this.memory.save(summarizeExecution(execution, clonePayload(execution)));
    }
    if (!isDeepStrictEqual(snapshot.executions, this.list())) this.persist(this.list());
  }

  save(execution: PendingExecution): PendingExecution {
    const summary = summarizeExecution(execution, clonePayload(execution));
    this.persist([...this.list().filter((item) => item.runId !== summary.runId), summary]);
    return this.memory.save(execution);
  }

  get(runId: Id): PendingExecution | undefined {
    return this.memory.get(runId);
  }

  getPayload(runId: Id): PendingExecutionPayload | undefined {
    return this.memory.getPayload(runId);
  }

  list(): readonly PendingExecution[] {
    return this.memory.list();
  }

  delete(runId: Id): boolean {
    if (!this.get(runId)) return false;
    this.persist(this.list().filter((item) => item.runId !== runId));
    return this.memory.delete(runId);
  }

  private persist(executions: readonly PendingExecution[]): void {
    writeJsonAtomic(this.filePath, { version: 1, executions });
  }
}
