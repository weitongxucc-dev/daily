import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ContextPackage, Evidence, EvidenceStatus, Id } from "../../contracts/src/index.ts";
import type { EvidenceStore } from "./coordinator.ts";

interface EvidenceSnapshot {
  version: 1;
  evidence: Evidence[];
}

interface ContextSnapshot {
  version: 1;
  packages: ContextPackage[];
}

export class JsonFileEvidenceStore implements EvidenceStore {
  private readonly items = new Map<Id, Evidence>();
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.restore();
  }

  save(evidence: Evidence): Evidence {
    const existing = this.items.get(evidence.id);
    if (existing) return existing;
    this.items.set(evidence.id, evidence);
    this.persist();
    return evidence;
  }

  list(): readonly Evidence[] {
    return [...this.items.values()].map(cloneEvidence);
  }

  get(id: Id): Evidence | undefined {
    const item = this.items.get(id);
    return item ? cloneEvidence(item) : undefined;
  }

  review(id: Id, status: EvidenceStatus, reviewedBy: Id): Evidence {
    const current = this.items.get(id);
    if (!current) throw new Error(`Evidence not found: ${id}`);
    const updated: Evidence = { ...current, status, reviewedBy, sync: { ...current.sync, version: current.sync.version + 1 } };
    this.items.set(id, updated);
    this.persist();
    return cloneEvidence(updated);
  }

  private restore(): void {
    if (!existsSync(this.filePath)) return;
    const snapshot = JSON.parse(readFileSync(this.filePath, "utf8")) as EvidenceSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.evidence)) throw new Error(`Unsupported Evidence snapshot: ${this.filePath}`);
    for (const item of snapshot.evidence) this.items.set(item.id, item);
  }

  private persist(): void {
    writeAtomic(this.filePath, { version: 1, evidence: [...this.items.values()] });
  }
}

export class JsonFileContextPackageStore {
  private readonly packages = new Map<Id, ContextPackage>();
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.restore();
  }

  save(contextPackage: ContextPackage): ContextPackage {
    this.packages.set(contextPackage.id, contextPackage);
    this.persist();
    return contextPackage;
  }

  get(id: Id): ContextPackage | undefined {
    return this.packages.get(id);
  }

  update(id: Id, patch: Partial<ContextPackage>): ContextPackage {
    const current = this.packages.get(id);
    if (!current) throw new Error(`Context Package not found: ${id}`);
    const updated = { ...current, ...patch, id };
    this.packages.set(id, updated);
    this.persist();
    return updated;
  }

  list(): readonly ContextPackage[] {
    return [...this.packages.values()];
  }

  private restore(): void {
    if (!existsSync(this.filePath)) return;
    const snapshot = JSON.parse(readFileSync(this.filePath, "utf8")) as ContextSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.packages)) throw new Error(`Unsupported Context Package snapshot: ${this.filePath}`);
    for (const item of snapshot.packages) this.packages.set(item.id, item);
  }

  private persist(): void {
    writeAtomic(this.filePath, { version: 1, packages: [...this.packages.values()] });
  }
}

function writeAtomic(filePath: string, value: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, JSON.stringify(value, null, 2), "utf8");
  renameSync(temporaryPath, filePath);
}

function cloneEvidence(item: Evidence): Evidence {
  return {
    ...item,
    sourceRef: { ...item.sourceRef, location: item.sourceRef.location ? { ...item.sourceRef.location } : undefined },
    limitations: [...item.limitations],
    unknowns: [...item.unknowns],
    parentEvidenceIds: [...item.parentEvidenceIds],
  };
}
