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

  const agentTwoContext = new ContextPackageBuilder(contextStore).build({
    id: "context-2",
    issueId: "issue-1",
    objective: "Diagnose support search friction",
    evidence: evidenceStore.list(),
    createdBy: "agent-2",
    createdAt: "2026-12-04T00:01:00.000Z",
  });
  const merged = new ContextPackageBuilder(contextStore).merge({
    id: "context-merged",
    packages: [context, agentTwoContext],
    createdBy: "agent-lead",
    createdAt: "2026-12-04T00:02:00.000Z",
  });
  const conflicted = contextStore.update(merged.id, {
    contradictions: [{ id: "conflict-1", statement: "Search is fast", evidenceIds: ["evidence-1"], status: "open" }],
    conflictingViews: [
      { id: "view-1", conflictId: "conflict-1", statement: "Search is fast", evidenceIds: ["evidence-1"], agentId: "agent-1", confidence: 0.4 },
      { id: "view-2", conflictId: "conflict-1", statement: "Search is slow", evidenceIds: ["evidence-1"], agentId: "agent-2", confidence: 0.8 },
    ],
    confidence: 0.6,
  });
  if (conflicted.sourceContextPackageIds?.length !== 2 || conflicted.conclusionSources?.length !== 2) throw new Error("merged context lineage missing");
  const reviewedConflict = contextStore.reviewConflict({
    contextPackageId: conflicted.id,
    conflictId: "conflict-1",
    status: "resolved",
    reviewerId: "reviewer-2",
    reviewedAt: "2026-12-04T00:03:00.000Z",
    selectedViewId: "view-2",
    resolution: "The slower observation is from the current workflow.",
    confidenceAfter: 0.85,
  }, auditStore);
  if (reviewedConflict.version !== conflicted.version + 1 || reviewedConflict.contradictions[0]?.status !== "resolved" || reviewedConflict.contradictions[0]?.reviewStatus !== "resolved") throw new Error("conflict review state missing");
  if (reviewedConflict.confidenceHistory?.at(-1)?.next !== 0.85) throw new Error("confidence change missing");
  if (auditStore.list(conflicted.id).some((record) => record.action === "context.conflict.reviewed") !== true) throw new Error("conflict review audit missing");
  if (new JsonFileContextPackageStore(contextPath).get("context-merged")?.conflictReviews?.[0]?.reviewerId !== "reviewer-2") throw new Error("conflict review restore failed");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
