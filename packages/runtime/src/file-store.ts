import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { DomainEvent, Id, Run, RunError, RunStatus } from "../../contracts/src/index.ts";
import { InMemoryRunStore, type Clock, type RunStore, systemClock } from "./index.ts";

interface RunStoreSnapshot {
  version: 1;
  runs: Run[];
  events: DomainEvent[];
}

/**
 * A small durable store for the desktop runtime. Writes are atomic so an
 * interrupted process leaves either the previous snapshot or the new one.
 */
export class JsonFileRunStore implements RunStore {
  private readonly memory: InMemoryRunStore;
  private readonly filePath: string;
  private readonly runIds = new Set<Id>();

  constructor(filePath: string, clock: Clock = systemClock) {
    this.filePath = filePath;
    this.memory = new InMemoryRunStore(clock);
    this.restore();
  }

  create(run: Run): Run {
    const stored = this.memory.create(run);
    this.runIds.add(stored.id);
    this.persist();
    return stored;
  }

  list(): readonly Run[] {
    return this.memory.list();
  }

  get(id: Id): Run | undefined {
    return this.memory.get(id);
  }

  getByIdempotencyKey(key: string): Run | undefined {
    return this.memory.getByIdempotencyKey(key);
  }

  attachOutputEvidence(id: Id, evidenceIds: readonly Id[]): Run {
    const updated = this.memory.attachOutputEvidence(id, evidenceIds);
    this.persist();
    return updated;
  }

  recordError(id: Id, error: RunError): Run {
    const updated = this.memory.recordError(id, error);
    this.persist();
    return updated;
  }

  transition(id: Id, status: RunStatus): Run {
    const updated = this.memory.transition(id, status);
    this.persist();
    return updated;
  }

  retry(id: Id, reason?: string): Run {
    const updated = this.memory.retry(id, reason);
    this.persist();
    return updated;
  }

  cancel(id: Id, reason?: string): Run {
    const updated = this.memory.cancel(id, reason);
    this.persist();
    return updated;
  }

  recoverable(): readonly Run[] {
    return this.memory.recoverable();
  }

  appendEvent(event: DomainEvent): boolean {
    const appended = this.memory.appendEvent(event);
    if (appended) this.persist();
    return appended;
  }

  events(): readonly DomainEvent[] {
    return this.memory.events();
  }

  private restore(): void {
    if (!existsSync(this.filePath)) return;
    const snapshot = JSON.parse(readFileSync(this.filePath, "utf8")) as RunStoreSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.runs) || !Array.isArray(snapshot.events)) {
      throw new Error(`Unsupported Run store snapshot: ${this.filePath}`);
    }
    for (const run of snapshot.runs) {
      this.memory.create(run);
      this.runIds.add(run.id);
    }
    for (const event of snapshot.events) this.memory.appendEvent(event);
  }

  private persist(): void {
    const snapshot: RunStoreSnapshot = {
      version: 1,
      runs: this.memorySnapshotRuns(),
      events: [...this.memory.events()],
    };
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(snapshot, null, 2), "utf8");
    renameSync(temporaryPath, this.filePath);
  }

  private memorySnapshotRuns(): Run[] {
    const runs: Run[] = [];
    for (const id of this.runIds) {
      const run = this.memory.get(id);
      if (run) runs.push(run);
    }
    return runs;
  }
}
