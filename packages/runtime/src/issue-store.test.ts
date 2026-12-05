import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Issue } from "../../contracts/src/index.ts";
import { JsonFileIssueStore } from "./issue-store.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-issues-"));
const filePath = join(directory, "issues.json");
const issue: Issue = {
  id: "issue-1",
  projectId: "workspace-1",
  typeId: "research",
  title: "Research customer workflow",
  status: "todo",
  inputContextPackageIds: [],
  outputContextPackageIds: [],
  runIds: [],
  artifactIds: [],
  relationIds: [],
  completionCriteria: [],
  customFields: {},
  sync: { status: "local", version: 1 },
  createdAt: "2026-12-05T00:00:00.000Z",
  updatedAt: "2026-12-05T00:00:00.000Z",
};

try {
  const first = new JsonFileIssueStore(filePath, [issue]);
  if (first.list().length !== 1 || first.get("issue-1")?.title !== issue.title) throw new Error("issue seed failed");
  first.update("issue-1", { status: "in_progress" });
  const second = new JsonFileIssueStore(filePath);
  if (second.get("issue-1")?.status !== "in_progress") throw new Error("issue persistence failed");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
