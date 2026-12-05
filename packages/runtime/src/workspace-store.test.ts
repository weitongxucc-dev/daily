import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkspaceSnapshot } from "./workspace-store.ts";
import { JsonFileWorkspaceStore } from "./workspace-store.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-workspace-"));
const filePath = join(directory, "workspace.json");
const seed: WorkspaceSnapshot = {
  version: 1,
  workspace: { id: "workspace-1", name: "Daily", createdAt: "2026-12-05T00:00:00.000Z", updatedAt: "2026-12-05T00:00:00.000Z" },
  projects: [{ id: "project-1", workspaceId: "workspace-1", name: "AI adoption", stageIds: ["stage-1"], issueTypeIds: ["type-1"], createdAt: "2026-12-05T00:00:00.000Z", updatedAt: "2026-12-05T00:00:00.000Z" }],
  stages: [{ id: "stage-1", projectId: "project-1", name: "Research", position: 0, createdAt: "2026-12-05T00:00:00.000Z", updatedAt: "2026-12-05T00:00:00.000Z" }],
  issueTypes: [{ id: "type-1", projectId: "project-1", name: "Research", fieldDefinitions: [], completionCriteria: [], createdAt: "2026-12-05T00:00:00.000Z", updatedAt: "2026-12-05T00:00:00.000Z" }],
};

try {
  const first = new JsonFileWorkspaceStore(filePath, seed);
  const created = first.createIssueType({ projectId: "project-1", name: "Diagnosis", fieldDefinitions: [{ id: "field-1", name: "confidence", label: "Confidence", type: "number", required: false }] });
  if (created.name !== "Diagnosis" || first.listIssueTypes("project-1").length !== 2) throw new Error("issue type creation failed");
  const second = new JsonFileWorkspaceStore(filePath, seed);
  if (second.get().issueTypes.length !== 2) throw new Error("workspace persistence failed");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
