import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { ConnectorError } from "./contracts.ts";
import { checkReaCliCompatibility, ReaCliTransport } from "./rea-cli.ts";
import { ReaConnector, type ReaAnalyzeInput, type ReaAnalyzeOutput } from "./rea.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-rea-cli-"));
const protocolFixture = fileURLToPath(new URL("../fixtures/rea-cli/rea-fixture.mjs", import.meta.url));
const agent = {
  id: "agent-test",
  name: "Research Agent",
  instructions: "Inspect the selected workspace and cite evidence.",
  model: { provider: "ollama", model: "qwen2.5", temperature: 0.2 },
  budget: { maxTokens: 1200 },
  approvalPolicy: { default: "human" as const, highRiskActions: ["write_files"], allowAgentToCreateIssues: false },
};

function script(name: string, body: string): string {
  const filePath = join(directory, name + ".mjs");
  writeFileSync(filePath, body, "utf8");
  return filePath;
}

function context(signal?: AbortSignal) {
  return {
    workspaceId: "workspace-test",
    actorId: "user-test",
    idempotencyKey: "rea-test-1",
    signal,
  };
}

try {
  const successCommand = script("success", `import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const input = JSON.parse(readFileSync(0, "utf8"));
assert.equal(input.targetPath, "/tmp/target");
assert.equal(input.question, "What is this?");
assert.deepEqual(input.agent, ${JSON.stringify(agent)});
process.stdout.write(JSON.stringify({ evidenceId: "ev-cli-1", normalizedResult: { finding: "ok" },
  coverage: { status: "complete", exhausted: true }, limitations: [], unknowns: [], provider: "rea-test", providerVersion: "1.2.3" }));`);
  const connector = new ReaConnector(new ReaCliTransport({ command: process.execPath, args: [successCommand, "analyze", "--json"], timeoutMs: 10_000 }));
  const result = await connector.call<ReaAnalyzeInput, ReaAnalyzeOutput>({
    capability: "analyze",
    input: { targetPath: "/tmp/target", question: "What is this?" },
    context: { ...context(), agent },
  });
  assert.equal(result.output.evidenceId, "ev-cli-1");
  assert.equal(result.evidence?.[0]?.sourceRef, "ev-cli-1");

  const wrappedCommand = script("wrapped", `process.stdin.resume(); process.stdout.write('{"output":{"evidenceId":"ev-wrapped","normalizedResult":null,"coverage":{},"limitations":[],"unknowns":[],"provider":"rea-test"}}');`);
  const wrapped = await new ReaCliTransport({ command: process.execPath, args: [wrappedCommand] }).analyze({ targetPath: "/tmp/target", question: "wrapped" }, context());
  assert.equal(wrapped.evidenceId, "ev-wrapped");

  const realProtocolCommand = script("real-protocol", `console.log(JSON.stringify({ rea_progress: { phase: "parse_javascript_sources" } }));
console.log(JSON.stringify({ summary: { evidence_id: "ev-real-protocol", normalized_result: { coverage: { status: "complete" }, limitations: [], unknowns: [], finding: "ok" }, provider: { name: "rea-analysis-view", version: "1" } } }));`);
  const progressProtocol = await new ReaCliTransport({ command: process.execPath, protocol: "rea-cli-json", args: [realProtocolCommand, "analyze-javascript-application", "{targetPath}", "--json"] }).analyze({ targetPath: "/tmp/target", question: "real protocol" }, context());
  assert.equal(progressProtocol.evidenceId, "ev-real-protocol");
  assert.equal(progressProtocol.provider, "rea-analysis-view");
  assert.deepEqual(progressProtocol.coverage, { status: "complete" });

  const invalidJsonCommand = script("invalid-json", `process.stdin.resume(); process.stdout.write('not-json');`);
  await assert.rejects(
    () => new ReaCliTransport({ command: process.execPath, args: [invalidJsonCommand] }).analyze({ targetPath: "/tmp/target", question: "invalid" }, context()),
    (error: unknown) => error instanceof ConnectorError && error.shape.code === "rea_cli_invalid_json",
  );

  const nonZeroCommand = script("non-zero", `process.stdin.resume(); process.stderr.write("sensitive-stderr-value"); process.exitCode = 7;`);
  await assert.rejects(
    () => new ReaCliTransport({ command: process.execPath, args: [nonZeroCommand] }).analyze({ targetPath: "/tmp/target", question: "non-zero" }, context()),
    (error: unknown) => error instanceof ConnectorError
      && error.shape.code === "rea_cli_failed"
      && !error.shape.message.includes("sensitive-stderr-value")
      && !JSON.stringify(error.shape.details).includes("sensitive-stderr-value"),
  );

  await assert.rejects(
    () => new ReaCliTransport({ command: process.execPath, args: ["-e", "process.stdin.resume(); setTimeout(() => {}, 1000)"], timeoutMs: 25 }).analyze({ targetPath: "/tmp/target", question: "timeout" }, context()),
    (error: unknown) => error instanceof ConnectorError && error.shape.code === "rea_cli_timeout",
  );

  const malformedResultCommand = script("malformed-result", `process.stdin.resume(); process.stdout.write('{"evidenceId":"missing-fields"}');`);
  await assert.rejects(
    () => new ReaCliTransport({ command: process.execPath, args: [malformedResultCommand] }).analyze({ targetPath: "/tmp/target", question: "malformed" }, context()),
    (error: unknown) => error instanceof ConnectorError && error.shape.code === "rea_cli_invalid_result",
  );

  const compatibility = await checkReaCliCompatibility({ command: process.execPath, versionArgs: [protocolFixture, "--version", "--json"] });
  assert.equal(compatibility.available, true);
  assert.equal(compatibility.analysisProtocol, "unverified");
  assert.equal(compatibility.version?.name, "rea-agents");
  assert.equal(compatibility.version?.version, "7.0.0-fixture");

  const realProtocol = new ReaCliTransport({
    command: process.execPath,
    protocol: "rea-cli-json",
    args: [protocolFixture, "analyze-javascript-application", "{targetPath}", "--json"],
  });
  const realResult = await realProtocol.analyze(
    { targetPath: "/tmp/fixture-target", question: "How does this work?", detail: "complete" },
    context(),
  );
  assert.equal(realResult.evidenceId, "ev_fixture_rea_cli");
  assert.equal(realResult.provider, "rea-agents");
  assert.equal(realResult.providerVersion, "7.0.0-fixture");
  assert.deepEqual(realResult.coverage, { status: "complete", scope: "root", exhausted: true });

  const failedProtocol = new ReaCliTransport({
    command: process.execPath,
    protocol: "rea-cli-json",
    args: [protocolFixture, "--fail", "{targetPath}"],
  });
  await assert.rejects(
    () => failedProtocol.analyze({ targetPath: "/tmp/fixture-target", question: "fail" }, context()),
    (error: unknown) => error instanceof ConnectorError
      && error.shape.code === "rea_cli_failed"
      && error.shape.details?.reaCode === "invalid_request"
      && error.shape.retryable === false,
  );

  const unavailable = await checkReaCliCompatibility({ command: join(directory, "missing-rea") });
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.analysisProtocol, "unverified");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
