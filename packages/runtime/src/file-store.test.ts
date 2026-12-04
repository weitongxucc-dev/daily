import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonFileRunStore } from "./file-store.ts";
import { createQueuedRun } from "./index.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-runtime-"));
const filePath = join(directory, "runs.json");
const clock = { now: () => "2026-12-04T00:00:00.000Z" };

try {
  const first = new JsonFileRunStore(filePath, clock);
  first.create(createQueuedRun({ id: "run-file-1", issueId: "issue-1", idempotencyKey: "issue-1:1" }, clock));
  first.transition("run-file-1", "dispatched");
  first.appendEvent({ type: "run.dispatched", eventId: "event-1", entityId: "run-file-1", payload: { runId: "run-file-1" } });

  const second = new JsonFileRunStore(filePath, clock);
  if (second.get("run-file-1")?.status !== "dispatched") throw new Error("file store did not restore run");
  if (second.events().length !== 1) throw new Error("file store did not restore events");
  if (second.appendEvent({ type: "run.dispatched", eventId: "event-1", entityId: "run-file-1", payload: { runId: "run-file-1" } })) {
    throw new Error("file store accepted duplicate event");
  }
  const snapshot = JSON.parse(readFileSync(filePath, "utf8")) as { version: number };
  if (snapshot.version !== 1) throw new Error("file store snapshot version missing");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
