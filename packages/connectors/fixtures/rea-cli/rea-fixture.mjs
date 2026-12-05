#!/usr/bin/env node

const args = process.argv.slice(2);

if (args.includes("--version")) {
  process.stdout.write(JSON.stringify({
    name: "rea-agents",
    version: "7.0.0-fixture",
    runtime: { id: "node", version: process.versions.node },
    platform: process.platform,
    architecture: process.arch,
  }));
  process.exit(0);
}

if (args.includes("--fail")) {
  process.stdout.write(JSON.stringify({
    error: {
      code: "invalid_request",
      message: "fixture rejected the request",
      retry_class: "change_first",
      details: { reason: "fixture" },
    },
  }));
  process.exit(1);
}

const targetPath = args.find((arg) => arg.startsWith("/"));
if (!targetPath) {
  process.stdout.write(JSON.stringify({
    error: { code: "PARSE_ERROR", message: "missing target path" },
  }));
  process.exit(2);
}

process.stdout.write(JSON.stringify({
  evidence_id: "ev_fixture_rea_cli",
  normalized_result: {
    workflow: "javascript-application",
    target_path: targetPath,
    findings: [{ statement: "fixture evidence" }],
  },
  raw_result: null,
  coverage: { status: "complete", scope: "root", exhausted: true },
  limitations: [],
  unknowns: [],
  provider: "rea-agents",
  provider_version: "7.0.0-fixture",
  target_digest: "sha256:fixture",
}));
