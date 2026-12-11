import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Id, ISODateTime, JsonValue } from "../../contracts/src/index.ts";

export type AuditEntityType = "issue" | "evidence" | "context_package" | "deliverable" | "artifact" | "verification";

export interface AuditRecord {
  id: Id;
  action: "issue.created" | "evidence.reviewed" | "context.created" | "context.reviewed" | "context.conflict.recorded" | "context.conflict.reviewed" | "deliverable.created" | "deliverable.exported" | "artifact.created" | "verification.created";
  entityType: AuditEntityType;
  entityId: Id;
  issueId?: Id;
  actorId: Id;
  occurredAt: ISODateTime;
  details?: Record<string, JsonValue>;
}

interface AuditSnapshot {
  version: 1;
  records: AuditRecord[];
}

export interface AuditStore {
  append(record: AuditRecord): AuditRecord;
  list(entityId?: Id): readonly AuditRecord[];
}

/** Durable, append-only local audit records for review and delivery actions. */
export class JsonFileAuditStore implements AuditStore {
  private readonly records: AuditRecord[] = [];
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    if (!existsSync(filePath)) return;
    const snapshot = JSON.parse(readFileSync(filePath, "utf8")) as AuditSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.records)) throw new Error(`Unsupported Audit snapshot: ${filePath}`);
    this.records.push(...snapshot.records.map(cloneRecord));
  }

  append(record: AuditRecord): AuditRecord {
    if (this.records.some((existing) => existing.id === record.id)) {
      return cloneRecord(this.records.find((existing) => existing.id === record.id)!);
    }
    this.records.push(cloneRecord(record));
    this.persist();
    return cloneRecord(record);
  }

  list(entityId?: Id): readonly AuditRecord[] {
    return this.records.filter((record) => !entityId || record.entityId === entityId).map(cloneRecord);
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify({ version: 1, records: this.records }, null, 2), "utf8");
    renameSync(temporaryPath, this.filePath);
  }
}

function cloneRecord(record: AuditRecord): AuditRecord {
  return { ...record, details: record.details ? { ...record.details } : undefined };
}
