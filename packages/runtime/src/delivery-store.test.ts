import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonFileArtifactStore, JsonFileVerificationStore } from "./delivery-store.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-delivery-store-"));
try {
  const artifacts = new JsonFileArtifactStore(join(directory, "artifacts.json"));
  const artifact = artifacts.create({ id: "artifact-pr-7", kind: "pull_request", name: "PR #7", uri: "https://github.test/pr/7", sourceIssueId: "issue-1", metadata: { capability: "create_pull_request" }, createdAt: "2026-12-07T00:00:00.000Z" });
  assert.deepEqual(artifacts.get(artifact.id), artifact);
  assert.deepEqual(artifacts.list("issue-1"), [artifact]);
  assert.deepEqual(new JsonFileArtifactStore(join(directory, "artifacts.json")).get(artifact.id), artifact);

  const verifications = new JsonFileVerificationStore(join(directory, "verifications.json"));
  const verification = verifications.create({ id: "verification-pr-7", artifactId: artifact.id, issueId: "issue-1", kind: "review", status: "passed", summary: "Pull Request was created.", evidenceIds: [], createdAt: "2026-12-07T00:00:00.000Z", completedAt: "2026-12-07T00:00:00.000Z" });
  assert.deepEqual(verifications.get(verification.id), verification);
  assert.deepEqual(new JsonFileVerificationStore(join(directory, "verifications.json")).list("issue-1"), [verification]);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
