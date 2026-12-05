import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalFilesConnector } from "./local-files.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-local-files-"));
try {
  writeFileSync(join(directory, "notes.md"), "Support agents search three systems.\n", "utf8");
  const connector = new LocalFilesConnector();
  const result = await connector.call({ capability: "inspect", input: { targetPath: directory, question: "Where do agents search?" }, context: { workspaceId: "workspace-1", actorId: "user-1", idempotencyKey: "inspect-1" } });
  if (result.evidence?.length !== 1 || !String(result.evidence[0]?.content).includes("Inspected 1")) throw new Error("local file evidence missing");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
