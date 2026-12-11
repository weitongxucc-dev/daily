// Electron boots the real built main process with a controlled write connector.
import assert from "node:assert/strict";
import { app } from "electron";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LocalFilesConnector } from "../../../dist-electron/packages/connectors/src/local-files.js";
import { ConnectorError } from "../../../dist-electron/packages/connectors/src/contracts.js";
import { JsonFileRunStore } from "../../../dist-electron/packages/runtime/src/file-store.js";

const root = process.env.DAILY_APPROVAL_FIXTURE;
assert.ok(root);
const effects = join(root, "effects");
const joint = process.env.DAILY_APPROVAL_JOINT === "1";
if (process.env.DAILY_APPROVAL_CRASH === "after-run") {
  const finish = JsonFileRunStore.prototype.finishConnectorCall;
  JsonFileRunStore.prototype.finishConnectorCall = function (call) {
    const saved = finish.call(this, call);
    if (call.status === "completed") {
      app.exit(87);
      // Unwind the handler before it can project the Context or reply to IPC.
      throw Error("Test interruption after terminal Run persistence");
    }
    return saved;
  };
}

const describe = LocalFilesConnector.prototype.describe;
LocalFilesConnector.prototype.describe = function () {
  const definition = describe.call(this);
  return { ...definition, capabilities: definition.capabilities.map(capability => ({
    ...capability, access: "write", requiresApproval: true,
  })) };
};
const receiptPath = request => join(effects, createHash("sha256").update(request.context.idempotencyKey).digest("hex") + ".json");
function response(request, receipt) {
  const sourceRef = "fixture://W-17/" + request.context.runId;
  const output = joint ? receipt.output : receipt;
  if (joint) {
    assert.equal(receipt.issueId, request.context.issueId);
    assert.equal(receipt.workspaceId, request.context.workspaceId);
    assert.equal(receipt.idempotencyKey, request.context.idempotencyKey);
    return { callId: request.context.idempotencyKey, output, evidence: [{
      sourceRef, sourceType: "local-files", sourceLocation: "W-17!A2:D2", observationType: "Observed",
      normalizedResult: { ...output, files: receipt.files },
      content: "W-17 09:00–09:12 · 12 分钟 · 时限 30 分钟",
    }] };
  }
  return { callId: request.context.idempotencyKey, output, evidence: [{
    sourceRef, sourceType: "w17-fixture", sourceLocation: "W-17!A2:D2", observationType: "Observed",
    normalizedResult: output, content: "W-17 09:00–09:12 · 12 分钟 · 时限 30 分钟",
  }] };
}
LocalFilesConnector.prototype.call = async function (request) {
  const { runId } = request.context;
  appendFileSync(join(root, "attempts.jsonl"), JSON.stringify(runId) + "\n", { flush: true });
  const fail = join(root, "fail-before-write");
  if (existsSync(fail)) {
    const input = readFileSync(fail, "utf8").trim();
    throw new ConnectorError({ code: "fixture_write_unavailable",
      message: "受控写入工具暂不可用" + (input ? " token=" + input : ""),
      retryable: true, effect: "not_applied" });
  }

  const interview = readFileSync(join(root, "workspace", joint ? "I-01.md" : "I-01.txt"), "utf8");
  const workbook = readFileSync(join(root, "workspace", "W-17.csv"), "utf8").trim();
  const [ticket, submittedAt, respondedAt, limit] = workbook.split("\n")[1].split(",");
  const minute = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const output = { runId, ticket, submittedAt, respondedAt, minutes: minute(respondedAt) - minute(submittedAt),
    limit: Number(limit), interview: interview.includes("I-01") ? "I-01" : null };
  const { workspaceId, issueId, idempotencyKey } = request.context;
  const receipt = joint ? { workspaceId, issueId, idempotencyKey, output, files: [
    { path: "I-01.md", excerpt: interview.trim() },
    { path: "W-17.csv", excerpt: workbook + "\n核算结果：用时 " + output.minutes + " 分钟，时限 " + output.limit + " 分钟。" },
  ] } : output;
  writeFileSync(receiptPath(request), JSON.stringify(receipt), { flag: "wx", flush: true });
  if (process.env.DAILY_APPROVAL_CRASH === "1") {
    app.exit(86);
    return new Promise(() => {});
  }
  return response(request, receipt);
};
LocalFilesConnector.prototype.reconcile = async function (request) {
  const file = receiptPath(request);
  if (existsSync(file)) return response(request, JSON.parse(readFileSync(file, "utf8")));
};
await import("../../../dist-electron/apps/desktop/src/main.js");
