import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  const filePath = join(directory, name);
  writeFileSync(filePath, `#!/bin/sh\nset -eu\n${body}\n`, "utf8");
  chmodSync(filePath, 0o700);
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
  const successCommand = script("success.sh", `input=$(cat)
case "$input" in
  *'"targetPath":"/tmp/target"'*'"question":"What is this?"'*'"agent":{"id":"agent-test"'*'"instructions":"Inspect the selected workspace and cite evidence."'*'"model":{"provider":"ollama","model":"qwen2.5","temperature":0.2}'*'"budget":{"maxTokens":1200}'*'"approvalPolicy":{"default":"human"'*) ;;
  *) exit 9 ;;
esac
printf '%s' '{"evidenceId":"ev-cli-1","normalizedResult":{"finding":"ok"},"coverage":{"status":"complete","exhausted":true},"limitations":[],"unknowns":[],"provider":"rea-test","providerVersion":"1.2.3"}'`);
  const connector = new ReaConnector(new ReaCliTransport({ command: successCommand, args: ["analyze", "--json"], timeoutMs: 10_000 }));
  const result = await connector.call<ReaAnalyzeInput, ReaAnalyzeOutput>({
    capability: "analyze",
    input: { targetPath: "/tmp/target", question: "What is this?" },
    context: { ...context(), agent },
  });
  assert.equal(result.output.evidenceId, "ev-cli-1");
  assert.equal(result.evidence?.[0]?.sourceRef, "ev-cli-1");

  const wrappedCommand = script("wrapped.sh", `cat >/dev/null
printf '%s' '{"output":{"evidenceId":"ev-wrapped","normalizedResult":null,"coverage":{},"limitations":[],"unknowns":[],"provider":"rea-test"}}'`);
  const wrapped = await new ReaCliTransport({ command: wrappedCommand }).analyze({ targetPath: "/tmp/target", question: "wrapped" }, context());
  assert.equal(wrapped.evidenceId, "ev-wrapped");

  const realProtocolCommand = script("real-protocol.sh", `printf '%s\\n' '{"rea_progress":{"phase":"parse_javascript_sources"}}' '{"summary":{"evidence_id":"ev-real-protocol","normalized_result":{"coverage":{"status":"complete"},"limitations":[],"unknowns":[],"finding":"ok"},"provider":{"name":"rea-analysis-view","version":"1"}}}'`);
  const progressProtocol = await new ReaCliTransport({ command: realProtocolCommand, protocol: "rea-cli-json", args: ["analyze-javascript-application", "{targetPath}", "--json"] }).analyze({ targetPath: "/tmp/target", question: "real protocol" }, context());
  assert.equal(progressProtocol.evidenceId, "ev-real-protocol");
  assert.equal(progressProtocol.provider, "rea-analysis-view");
  assert.deepEqual(progressProtocol.coverage, { status: "complete" });

  const invalidJsonCommand = script("invalid-json.sh", `cat >/dev/null
printf '%s' 'not-json'`);
  await assert.rejects(
    () => new ReaCliTransport({ command: invalidJsonCommand }).analyze({ targetPath: "/tmp/target", question: "invalid" }, context()),
    (error: unknown) => error instanceof ConnectorError && error.shape.code === "rea_cli_invalid_json",
  );

  const nonZeroCommand = script("non-zero.sh", `cat >/dev/null
printf '%s' 'sensitive-stderr-value' >&2
exit 7`);
  await assert.rejects(
    () => new ReaCliTransport({ command: nonZeroCommand }).analyze({ targetPath: "/tmp/target", question: "non-zero" }, context()),
    (error: unknown) => error instanceof ConnectorError
      && error.shape.code === "rea_cli_failed"
      && !error.shape.message.includes("sensitive-stderr-value")
      && !JSON.stringify(error.shape.details).includes("sensitive-stderr-value"),
  );

  await assert.rejects(
    () => new ReaCliTransport({ command: process.execPath, args: ["-e", "process.stdin.resume(); setTimeout(() => {}, 1000)"], timeoutMs: 25 }).analyze({ targetPath: "/tmp/target", question: "timeout" }, context()),
    (error: unknown) => error instanceof ConnectorError && error.shape.code === "rea_cli_timeout",
  );

  const malformedResultCommand = script("malformed-result.sh", `cat >/dev/null
printf '%s' '{"evidenceId":"missing-fields"}'`);
  await assert.rejects(
    () => new ReaCliTransport({ command: malformedResultCommand }).analyze({ targetPath: "/tmp/target", question: "malformed" }, context()),
    (error: unknown) => error instanceof ConnectorError && error.shape.code === "rea_cli_invalid_result",
  );

  const compatibility = await checkReaCliCompatibility({ command: protocolFixture });
  assert.equal(compatibility.available, true);
  assert.equal(compatibility.analysisProtocol, "unverified");
  assert.equal(compatibility.version?.name, "rea-agents");
  assert.equal(compatibility.version?.version, "7.0.0-fixture");

  const realProtocol = new ReaCliTransport({
    command: protocolFixture,
    protocol: "rea-cli-json",
    args: ["analyze-javascript-application", "{targetPath}", "--json"],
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
    command: protocolFixture,
    protocol: "rea-cli-json",
    args: ["--fail", "{targetPath}"],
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
