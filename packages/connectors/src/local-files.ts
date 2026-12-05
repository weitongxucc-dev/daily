import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { ConnectorError } from "./contracts.ts";
import type { ConnectorCallRequest, ConnectorCallResponse, ConnectorClient, ConnectorContext, ConnectorDefinition } from "./contracts.ts";

export interface LocalFilesInspectInput {
  targetPath: string;
  question: string;
  maxFiles?: number;
  maxBytesPerFile?: number;
}

const definition: ConnectorDefinition = {
  id: "local-files",
  name: "Local Files",
  kind: "file",
  version: "0.1.0",
  dataLocality: "local",
  runtimeRequirements: ["authorized-workspace-path"],
  capabilities: [{
    name: "inspect",
    description: "Inspect text files in an authorized local workspace and produce source-backed evidence.",
    access: "read",
    inputSchema: { type: "object", required: ["targetPath", "question"] },
    outputSchema: { type: "object", required: ["files", "question"] },
    producesEvidence: true,
    supportsCancellation: false,
    supportsPagination: true,
    requiresApproval: false,
  }],
};

export class LocalFilesConnector implements ConnectorClient {
  describe(): ConnectorDefinition {
    return definition;
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    return { ok: true, message: "Local file inspection is available." };
  }

  async call<TInput, TOutput>(request: ConnectorCallRequest<TInput>): Promise<ConnectorCallResponse<TOutput>> {
    if (request.capability !== "inspect") {
      throw new ConnectorError({ code: "capability_not_found", message: `Local Files capability not found: ${request.capability}`, retryable: false });
    }
    const input = request.input as LocalFilesInspectInput;
    try {
      const result = await inspectDirectory(input, request.context);
      return {
        callId: request.context.idempotencyKey,
        output: result as TOutput,
        evidence: [{
          sourceRef: result.digest,
          sourceType: "local-files",
          sourceLocation: result.root,
          observationType: "Observed",
          content: result.summary,
          normalizedResult: result,
          targetDigest: result.digest,
          coverage: { status: result.truncated ? "partial" : "complete", examined: result.files.length, exhausted: !result.truncated, scope: result.root },
          limitations: result.truncated ? ["The inspection stopped at the configured file limit."] : [],
          unknowns: result.files.length === 0 ? ["No readable text files were found in the selected workspace."] : [],
          provider: "daily-local-files",
          providerVersion: definition.version,
        }],
      };
    } catch (error) {
      throw new ConnectorError({ code: "local_inspection_failed", message: error instanceof Error ? error.message : String(error), retryable: false, details: { targetPath: input.targetPath } });
    }
  }
}

async function inspectDirectory(input: LocalFilesInspectInput, context: ConnectorContext): Promise<{ root: string; question: string; files: Array<{ path: string; bytes: number; excerpt: string }>; truncated: boolean; summary: string; digest: string }> {
  const root = path.resolve(input.targetPath);
  const maxFiles = Math.max(1, Math.min(input.maxFiles ?? 40, 200));
  const maxBytes = Math.max(512, Math.min(input.maxBytesPerFile ?? 32_000, 128_000));
  const paths = await collectTextFiles(root, maxFiles);
  const files: Array<{ path: string; bytes: number; excerpt: string }> = [];
  for (const filePath of paths) {
    if (context.signal?.aborted) throw new Error("Local inspection was cancelled");
    const buffer = await readFile(filePath);
    if (buffer.includes(0)) continue;
    const text = buffer.toString("utf8");
    files.push({ path: path.relative(root, filePath) || path.basename(filePath), bytes: buffer.byteLength, excerpt: text.slice(0, maxBytes) });
  }
  const digest = createHash("sha256").update(JSON.stringify({ root, question: input.question, files: files.map((file) => ({ path: file.path, bytes: file.bytes, excerpt: file.excerpt })) })).digest("hex");
  const summary = `Inspected ${files.length} text file(s) in ${root} for: ${input.question}`;
  return { root, question: input.question, files, truncated: paths.length >= maxFiles, summary, digest };
}

async function collectTextFiles(root: string, maxFiles: number): Promise<string[]> {
  const results: string[] = [];
  const ignored = new Set([".git", "node_modules", "dist", "build", ".next", "coverage"]);
  async function visit(directory: string): Promise<void> {
    if (results.length >= maxFiles) return;
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (results.length >= maxFiles || ignored.has(entry.name)) continue;
      const filePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(filePath);
      } else if (entry.isFile() && isTextCandidate(entry.name)) {
        const fileInfo = await stat(filePath);
        if (fileInfo.size <= 128_000) results.push(filePath);
      }
    }
  }
  await visit(root);
  return results;
}

function isTextCandidate(fileName: string): boolean {
  return /\.(md|mdx|txt|json|yaml|yml|csv|ts|tsx|js|jsx|py|go|rs|java|kt|swift|html|css|scss|sql|xml)$/i.test(fileName);
}

