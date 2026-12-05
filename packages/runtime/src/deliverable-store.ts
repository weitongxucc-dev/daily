import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Deliverable, Id } from "../../contracts/src/index.ts";

interface DeliverableSnapshot {
  version: 1;
  deliverables: Deliverable[];
}

export class JsonFileDeliverableStore {
  private readonly filePath: string;
  private readonly deliverables = new Map<Id, Deliverable>();

  constructor(filePath: string) {
    this.filePath = filePath;
    if (!existsSync(filePath)) return;
    const snapshot = JSON.parse(readFileSync(filePath, "utf8")) as DeliverableSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.deliverables)) throw new Error(`Unsupported Deliverable snapshot: ${filePath}`);
    for (const deliverable of snapshot.deliverables) this.deliverables.set(deliverable.id, cloneDeliverable(deliverable));
  }

  list(): readonly Deliverable[] {
    return [...this.deliverables.values()].map(cloneDeliverable);
  }

  get(id: Id): Deliverable | undefined {
    const deliverable = this.deliverables.get(id);
    return deliverable ? cloneDeliverable(deliverable) : undefined;
  }

  save(deliverable: Deliverable): Deliverable {
    this.deliverables.set(deliverable.id, cloneDeliverable(deliverable));
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify({ version: 1, deliverables: [...this.deliverables.values()] }, null, 2), "utf8");
    renameSync(temporaryPath, this.filePath);
    return cloneDeliverable(deliverable);
  }
}

function cloneDeliverable(deliverable: Deliverable): Deliverable {
  return { ...deliverable, sourceContextPackageIds: [...deliverable.sourceContextPackageIds] };
}
