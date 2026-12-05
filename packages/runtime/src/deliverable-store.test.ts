import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Deliverable } from "../../contracts/src/index.ts";
import { JsonFileDeliverableStore } from "./deliverable-store.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-deliverables-"));
const deliverable: Deliverable = { id: "deliverable-1", issueId: "issue-1", title: "Research summary", format: "markdown", content: "# Summary", sourceContextPackageIds: ["context-1"], status: "draft", createdAt: "2026-12-05T00:00:00.000Z", updatedAt: "2026-12-05T00:00:00.000Z" };
try {
  new JsonFileDeliverableStore(join(directory, "deliverables.json")).save(deliverable);
  if (new JsonFileDeliverableStore(join(directory, "deliverables.json")).get(deliverable.id)?.content !== "# Summary") throw new Error("deliverable restore failed");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
