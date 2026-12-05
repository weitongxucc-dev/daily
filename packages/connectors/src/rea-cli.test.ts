import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { ConnectorError } from "./contracts.ts";
import { ReaCliTransport } from "./rea-cli.ts";
import { ReaConnector, type ReaAnalyzeInput, type ReaAnalyzeOutput } from "./rea.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-rea-cli-"));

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
  *'"targetPath":"/tmp/target"'*'"question":"What is this?"'*) ;;
  *) exit 9 ;;
esac
printf '%s' '{"evidenceId":"ev-cli-1","normalizedResult":{"finding":"ok"},"coverage":{"status":"complete","exhausted":true},"limitations":[],"unknowns":[],"provider":"rea-test","providerVersion":"1.2.3"}'`);
  const connector = new ReaConnector(new ReaCliTransport({ command: successCommand, args: ["analyze", "--json"], timeoutMs: 2_000 }));
  const result = await connector.call<ReaAnalyzeInput, ReaAnalyzeOutput>({
    capability: "analyze",
    input: { targetPath: "/tmp/target", question: "What is this?" },
    context: context(),
  });
  assert.equal(result.output.evidenceId, "ev-cli-1");
  assert.equal(result.evidence?.[0]?.sourceRef, "ev-cli-1");

  const wrappedCommand = script("wrapped.sh", `cat >/dev/null
printf '%s' '{"output":{"evidenceId":"ev-wrapped","normalizedResult":null,"coverage":{},"limitations":[],"unknowns":[],"provider":"rea-test"}}'`);
  const wrapped = await new ReaCliTransport({ command: wrappedCommand }).analyze({ targetPath: "/tmp/target", question: "wrapped" }, context());
  assert.equal(wrapped.evidenceId, "ev-wrapped");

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

  const timeoutCommand = script("timeout.sh", `cat >/dev/null
sleep 1`);
  await assert.rejects(
    () => new ReaCliTransport({ command: timeoutCommand, timeoutMs: 25 }).analyze({ targetPath: "/tmp/target", question: "timeout" }, context()),
    (error: unknown) => error instanceof ConnectorError && error.shape.code === "rea_cli_timeout",
  );

  const malformedResultCommand = script("malformed-result.sh", `cat >/dev/null
printf '%s' '{"evidenceId":"missing-fields"}'`);
  await assert.rejects(
    () => new ReaCliTransport({ command: malformedResultCommand }).analyze({ targetPath: "/tmp/target", question: "malformed" }, context()),
    (error: unknown) => error instanceof ConnectorError && error.shape.code === "rea_cli_invalid_result",
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
