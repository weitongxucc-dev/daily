import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "daily-workspace-selection-"));
const electronDirectory = join(process.cwd(), "apps/desktop/src/main/services/node_modules/electron");
const electronParent = join(electronDirectory, "..");
const electronParentExisted = existsSync(electronParent);

try {
  mkdirSync(electronDirectory, { recursive: true });
  writeFileSync(join(electronDirectory, "package.json"), '{"name":"electron","main":"index.cjs"}\n', "utf8");
  writeFileSync(join(electronDirectory, "index.cjs"), "exports.safeStorage = { isEncryptionAvailable: () => false };\n", "utf8");
  const { DailyRuntimeService } = await import("../../../apps/desktop/src/main/services/daily-runtime.ts");
  const first = new DailyRuntimeService(directory);
  const workspacePath = join(directory, "workspace.json");
  const snapshot = JSON.parse(readFileSync(workspacePath, "utf8")) as { projects: Array<Record<string, unknown>> };
  snapshot.projects.push({ id: "daily-project-2", workspaceId: "daily-workspace", name: "Second project", description: "Project selection test", stageIds: [], issueTypeIds: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  writeFileSync(workspacePath, JSON.stringify(snapshot, null, 2), "utf8");

  const second = new DailyRuntimeService(directory);
  assert.throws(() => second.setProject("missing-project"), /Project not found/);
  const selected = second.setProject("daily-project-2");
  assert.equal(selected.selectedProjectId, "daily-project-2");

  const restarted = new DailyRuntimeService(directory);
  assert.equal(restarted.getWorkspace().selectedProjectId, "daily-project-2");
} finally {
  rmSync(directory, { recursive: true, force: true });
  rmSync(electronDirectory, { recursive: true, force: true });
  if (!electronParentExisted) rmSync(electronParent, { recursive: true, force: true });
}
