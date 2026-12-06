import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ConnectorContext } from "../../connectors/src/contracts.ts";
import type { Id, JsonValue } from "../../contracts/src/index.ts";

/** Connector request data retained while a Run waits for human approval. */
export type PendingExecutionContext = Omit<ConnectorContext, "runId">;

export interface PendingExecution {
  runId: Id;
  connectorId: string;
  capability: string;
  input: JsonValue;
  context: PendingExecutionContext;
  agentId?: Id;
}

export interface PendingExecutionStore {
  save(execution: PendingExecution): PendingExecution;
  get(runId: Id): PendingExecution | undefined;
  list(): readonly PendingExecution[];
  delete(runId: Id): boolean;
}

export class InMemoryPendingExecutionStore implements PendingExecutionStore {
  private readonly executions = new Map<Id, PendingExecution>();

  save(execution: PendingExecution): PendingExecution {
    const stored = cloneExecution(execution);
    this.executions.set(stored.runId, stored);
    return cloneExecution(stored);
  }

  get(runId: Id): PendingExecution | undefined {
    const execution = this.executions.get(runId);
    return execution ? cloneExecution(execution) : undefined;
  }

  list(): readonly PendingExecution[] {
    return [...this.executions.values()].map(cloneExecution);
  }

  delete(runId: Id): boolean {
    return this.executions.delete(runId);
  }
}

interface PendingExecutionSnapshot {
  version: 1;
  executions: PendingExecution[];
}

/** Durable local store used by the desktop runtime across process restarts. */
export class JsonFilePendingExecutionStore implements PendingExecutionStore {
  private readonly memory: InMemoryPendingExecutionStore;
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.memory = new InMemoryPendingExecutionStore();
    this.restore();
  }

  save(execution: PendingExecution): PendingExecution {
    const stored = this.memory.save(execution);
    this.persist();
    return stored;
  }

  get(runId: Id): PendingExecution | undefined {
    return this.memory.get(runId);
  }

  list(): readonly PendingExecution[] {
    return this.memory.list();
  }

  delete(runId: Id): boolean {
    const deleted = this.memory.delete(runId);
    if (deleted) this.persist();
    return deleted;
  }

  private restore(): void {
    if (!existsSync(this.filePath)) return;
    const snapshot = JSON.parse(readFileSync(this.filePath, "utf8")) as PendingExecutionSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.executions)) {
      throw new Error(`Unsupported Pending Execution snapshot: ${this.filePath}`);
    }
    for (const execution of snapshot.executions) this.memory.save(execution);
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify({ version: 1, executions: this.memory.list() }, null, 2), "utf8");
    renameSync(temporaryPath, this.filePath);
  }
}

function cloneExecution(execution: PendingExecution): PendingExecution {
  return JSON.parse(JSON.stringify(execution)) as PendingExecution;
}
