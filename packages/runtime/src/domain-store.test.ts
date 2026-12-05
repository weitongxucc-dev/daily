import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Evidence } from "../../contracts/src/index.ts";
import { ContextPackageBuilder } from "./context.ts";
import { JsonFileAuditStore } from "./audit.ts";
import { JsonFileContextPackageStore, JsonFileEvidenceStore } from "./domain-store.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-domain-"));
const evidencePath = join(directory, "evidence.json");
const contextPath = join(directory, "context.json");
const evidence: Evidence = {
  id: "evidence-1",
  sourceRef: { id: "source-1", type: "interview" },
  producedAt: "2026-12-04T00:00:00.000Z",
  content: "The support team searches across three systems.",
  observationType: "observed",
  coverage: { status: "complete" },
  limitations: [],
  unknowns: ["Search success rate is not measured."],
  digest: "digest-1",
  parentEvidenceIds: [],
  status: "normalized",
  sync: { status: "local", version: 1 },
};

try {
  const evidenceStore = new JsonFileEvidenceStore(evidencePath);
  evidenceStore.save(evidence);
  const contextStore = new JsonFileContextPackageStore(contextPath);
  const context = new ContextPackageBuilder(contextStore).build({
    id: "context-1",
    issueId: "issue-1",
    objective: "Diagnose support search friction",
    evidence: evidenceStore.list(),
    createdBy: "agent-1",
    createdAt: "2026-12-04T00:00:00.000Z",
  });
  if (context.evidenceRefs[0] !== "evidence-1") throw new Error("context evidence reference missing");
  if (context.status !== "draft") throw new Error("context status incorrect");
  if (contextStore.update("context-1", { status: "approved", freshness: "current" }).status !== "approved") throw new Error("context review update failed");
  if (new JsonFileEvidenceStore(evidencePath).list().length !== 1) throw new Error("evidence restore failed");
  if (new JsonFileContextPackageStore(contextPath).get("context-1")?.digest !== context.digest) throw new Error("context restore failed");
  const reviewed = evidenceStore.review("evidence-1", "approved", "reviewer-1");
  if (reviewed.status !== "approved" || reviewed.reviewedBy !== "reviewer-1") throw new Error("evidence review failed");
  if (new JsonFileEvidenceStore(evidencePath).get("evidence-1")?.reviewedBy !== "reviewer-1") throw new Error("evidence review restore failed");
  const auditStore = new JsonFileAuditStore(join(directory, "audit.json"));
  auditStore.append({ id: "audit-1", action: "evidence.reviewed", entityType: "evidence", entityId: "evidence-1", actorId: "reviewer-1", occurredAt: "2026-12-04T00:00:00.000Z", details: { status: "approved" } });
  if (new JsonFileAuditStore(join(directory, "audit.json")).list("evidence-1").length !== 1) throw new Error("audit restore failed");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
