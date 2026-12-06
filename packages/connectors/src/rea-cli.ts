import { spawn } from "node:child_process";
import type {
  ChildProcessWithoutNullStreams,
  SpawnOptions,
} from "node:child_process";
import { ConnectorError } from "./contracts.ts";
import type {
  ConnectorContext,
} from "./contracts.ts";
import type {
  ReaAnalyzeInput,
  ReaAnalyzeOutput,
  ReaTransport,
} from "./rea.ts";

/** Configuration for the local REA executable.
 *
 * The command is started directly with `shell: false`. Analysis input is sent
 * as one JSON document on stdin, so user-controlled values never become
 * command-line arguments.
 */
export interface ReaCliTransportOptions {
  command: string;
  args?: readonly string[];
  /**
   * `json-stdin` is Daily's original adapter protocol. `rea-cli-json` invokes
   * an installed REA command that accepts its target as an argv placeholder
   * and emits a complete Evidence JSON document on stdout.
   */
  protocol?: ReaCliProtocol;
  /** Arguments used by `checkReaCliCompatibility`, defaulting to `--version --json`. */
  versionArgs?: readonly string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  maxOutputBytes?: number;
}

export type ReaCliProtocol = "json-stdin" | "rea-cli-json";

export type ReaCliConfig = ReaCliTransportOptions;

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const MAX_TIMEOUT_MS = 24 * 60 * 60 * 1000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

interface NormalizedReaCliTransportOptions {
  command: string;
  args: readonly string[];
  protocol: ReaCliProtocol;
  versionArgs: readonly string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  maxOutputBytes: number;
}

/** Runs the REA CLI's JSON-over-stdin/stdout protocol. */
export class ReaCliTransport implements ReaTransport {
  private readonly options: NormalizedReaCliTransportOptions;

  constructor(options: ReaCliTransportOptions) {
    const command = options.command.trim();
    if (!command) throw new Error("REA CLI command is required");
    if (options.args?.some((arg) => typeof arg !== "string")) {
      throw new Error("REA CLI arguments must be strings");
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
      throw new Error(`REA CLI timeout must be an integer between 1 and ${MAX_TIMEOUT_MS} ms`);
    }
    const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
    if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 1 || maxOutputBytes > MAX_OUTPUT_BYTES) {
      throw new Error(`REA CLI output limit must be an integer between 1 and ${MAX_OUTPUT_BYTES} bytes`);
    }

    this.options = {
      command,
      args: [...(options.args ?? [])],
      protocol: options.protocol ?? "json-stdin",
      versionArgs: [...(options.versionArgs ?? ["--version", "--json"])],
      cwd: options.cwd,
      env: options.env,
      timeoutMs,
      maxOutputBytes,
    };
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    if (this.options.protocol === "json-stdin") {
      return { ok: true, message: "REA JSON-over-stdin transport is configured." };
    }
    const report = await checkReaCliCompatibility({
      command: this.options.command,
      versionArgs: this.options.versionArgs,
      cwd: this.options.cwd,
      env: this.options.env,
      timeoutMs: this.options.timeoutMs,
      maxOutputBytes: this.options.maxOutputBytes,
    });
    return {
      ok: report.available,
      message: report.message,
    };
  }

  async analyze(input: ReaAnalyzeInput, context: ConnectorContext): Promise<ReaAnalyzeOutput> {
    validateAnalyzeInput(input);
    if (context.signal?.aborted) throw cliError("rea_cli_cancelled", "REA CLI analysis was cancelled", false);

    const payload = JSON.stringify({
      targetPath: input.targetPath,
      question: input.question,
      ...(input.provider === undefined ? {} : { provider: input.provider }),
      ...(input.detail === undefined ? {} : { detail: input.detail }),
      ...(input.agent === undefined ? {} : { agent: input.agent }),
    });
    const child = this.startProcess(input);

    return new Promise<ReaAnalyzeOutput>((resolve, reject) => {
      let stdout = "";
      let stdoutBytes = 0;
      let settled = false;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let forceKill: ReturnType<typeof setTimeout> | undefined;

      const finish = (callback: () => void): void => {
        if (settled) return;
        settled = true;
        if (timeout) clearTimeout(timeout);
        if (forceKill) clearTimeout(forceKill);
        context.signal?.removeEventListener("abort", onAbort);
        callback();
      };

      const terminate = (signal: NodeJS.Signals = "SIGTERM"): void => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        if (process.platform !== "win32" && child.pid) {
          try {
            process.kill(-child.pid, signal);
            return;
          } catch {
            // Fall back to the child handle if the process group has exited.
          }
        }
        try {
          child.kill(signal);
        } catch {
          // A process may exit between the state check and kill call.
        }
      };

      const onAbort = (): void => {
        finish(() => {
          terminate();
          reject(cliError("rea_cli_cancelled", "REA CLI analysis was cancelled", false));
        });
      };

      timeout = setTimeout(() => {
        finish(() => {
          terminate();
          forceKill = setTimeout(() => terminate("SIGKILL"), 100);
          reject(
            cliError("rea_cli_timeout", "REA CLI analysis timed out", true, {
              timeoutMs: this.options.timeoutMs,
            }),
          );
        });
      }, this.options.timeoutMs);

      context.signal?.addEventListener("abort", onAbort, { once: true });
      child.stdout.on("data", (chunk: Buffer | string) => {
        const bytes = Buffer.byteLength(chunk);
        stdoutBytes += bytes;
        if (stdoutBytes > this.options.maxOutputBytes) {
          finish(() => {
            terminate();
            reject(
              cliError(
                "rea_cli_output_too_large",
                "REA CLI output exceeded the configured limit",
                false,
                { maxOutputBytes: this.options.maxOutputBytes },
              ),
            );
          });
          return;
        }
        stdout += chunk.toString();
      });
      // Stderr is intentionally drained but never included in an error. CLI
      // diagnostics can contain credentials or other sensitive parameters.
      child.stderr.on("data", () => undefined);
      child.once("error", (error) => {
        const reason = "code" in error && typeof error.code === "string" ? error.code : "spawn_error";
        finish(() =>
          reject(cliError("rea_cli_spawn_failed", "Unable to start the REA CLI", false, { reason })),
        );
      });
      child.once("close", (code, signal) => {
        if (settled) return;
        if (code !== 0) {
          const reaError = this.options.protocol === "rea-cli-json" ? readReaCliError(stdout) : undefined;
          finish(() =>
            reject(
              cliError("rea_cli_failed", "REA CLI exited with a non-zero status", reaError?.details?.retry_class === "same_call", {
                exitCode: code,
                signal: signal ?? undefined,
                ...(reaError?.code ? { reaCode: reaError.code } : {}),
                ...(reaError?.message ? { reaMessage: reaError.message } : {}),
                ...(reaError?.details ? { reaDetails: reaError.details } : {}),
              }),
            ),
          );
          return;
        }
        let parsed: unknown;
        try {
          parsed = this.options.protocol === "rea-cli-json" ? parseReaCliOutput(stdout) : JSON.parse(stdout);
        } catch {
          finish(() => reject(cliError("rea_cli_invalid_json", "REA CLI returned invalid JSON", false)));
          return;
        }
        try {
          const result = parseReaAnalyzeOutput(parsed);
          finish(() => resolve(result));
        } catch (error) {
          finish(() => reject(error));
        }
      });

      if (this.options.protocol === "rea-cli-json") {
        child.stdin.end();
      } else {
        try {
          child.stdin.end(payload);
        } catch {
          finish(() => {
            terminate();
            reject(cliError("rea_cli_stdin_failed", "Unable to send input to the REA CLI", false));
          });
        }
      }
    });
  }

  private startProcess(input: ReaAnalyzeInput): ChildProcessWithoutNullStreams {
    const spawnOptions: SpawnOptions = {
      cwd: this.options.cwd,
      env: this.options.env ? { ...process.env, ...this.options.env } : process.env,
      detached: process.platform !== "win32",
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    };
    const args = this.options.protocol === "rea-cli-json"
      ? materializeReaCliArgs(this.options.args, input)
      : [...this.options.args];
    return spawn(this.options.command, args, spawnOptions) as ChildProcessWithoutNullStreams;
  }
}

/** Alias that makes the transport's CLI nature explicit for dependency injection. */
export const CliReaTransport = ReaCliTransport;

export interface ReaCliCompatibilityOptions {
  command: string;
  versionArgs?: readonly string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  maxOutputBytes?: number;
}

export interface ReaCliCompatibilityReport {
  available: boolean;
  /** A successful version probe does not claim that an analysis target was run. */
  analysisProtocol: "unverified";
  command: string;
  version?: {
    name?: string;
    version?: string;
    runtime?: unknown;
    platform?: string;
  };
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
  message: string;
}

/**
 * Performs a read-only version probe against an installed REA command. This
 * intentionally does not run an analysis target, so a passing report only
 * establishes that the executable is callable and returns its JSON metadata.
 */
export async function checkReaCliCompatibility(
  options: ReaCliCompatibilityOptions,
): Promise<ReaCliCompatibilityReport> {
  const command = options.command.trim();
  if (!command) {
    return unavailableCompatibility(command, "REA CLI command is required");
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const args = [...(options.versionArgs ?? ["--version", "--json"])];
  let child: ChildProcessWithoutNullStreams;
  try {
    child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ? { ...process.env, ...options.env } : process.env,
      detached: process.platform !== "win32",
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    }) as ChildProcessWithoutNullStreams;
  } catch {
    return unavailableCompatibility(command, "Unable to start the REA CLI");
  }

  child.stdin.end();

  return new Promise<ReaCliCompatibilityReport>((resolve) => {
    let stdout = "";
    let stdoutBytes = 0;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (report: ReaCliCompatibilityReport): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(report);
    };
    const terminate = (): void => {
      try {
        child.kill("SIGTERM");
      } catch {
        // The process may have exited between the probe and cleanup.
      }
    };
    timer = setTimeout(() => {
      terminate();
      finish(unavailableCompatibility(command, "REA CLI version probe timed out"));
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer | string) => {
      stdoutBytes += Buffer.byteLength(chunk);
      if (stdoutBytes > maxOutputBytes) {
        terminate();
        finish(unavailableCompatibility(command, "REA CLI version output exceeded the configured limit"));
        return;
      }
      stdout += chunk.toString();
    });
    child.stderr.on("data", () => undefined);
    child.once("error", (error) => {
      const reason = "code" in error && typeof error.code === "string" ? error.code : "spawn_error";
      finish({
        ...unavailableCompatibility(command, "Unable to start the REA CLI"),
        error: { code: "rea_cli_probe_spawn_failed", message: "Unable to start the REA CLI", details: { reason } },
      });
    });
    child.once("close", (code, signal) => {
      if (settled) return;
      if (code !== 0) {
        const error = readReaCliError(stdout);
        finish({
          ...unavailableCompatibility(command, "REA CLI version probe exited unsuccessfully"),
          error: {
            code: error?.code ?? "rea_cli_probe_failed",
            message: error?.message ?? "REA CLI version probe exited unsuccessfully",
            details: { exitCode: code, signal: signal ?? undefined, ...(error?.details ?? {}) },
          },
        });
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(stdout);
      } catch {
        finish({
          ...unavailableCompatibility(command, "REA CLI version probe returned invalid JSON"),
          error: { code: "rea_cli_probe_invalid_json", message: "REA CLI version probe returned invalid JSON" },
        });
        return;
      }
      if (!isRecord(parsed)) {
        finish({
          ...unavailableCompatibility(command, "REA CLI version probe returned a non-object"),
          error: { code: "rea_cli_probe_invalid_result", message: "REA CLI version probe returned a non-object" },
        });
        return;
      }
      if (typeof parsed.version !== "string" || !parsed.version) {
        finish({
          ...unavailableCompatibility(command, "REA CLI version probe omitted a version"),
          error: { code: "rea_cli_probe_invalid_result", message: "REA CLI version probe omitted a version" },
        });
        return;
      }
      if (parsed.name !== undefined && parsed.name !== "rea-agents" && parsed.name !== "rea") {
        finish({
          ...unavailableCompatibility(command, "Version probe did not identify rea-agents"),
          error: {
            code: "rea_cli_probe_unexpected_cli",
            message: "Version probe did not identify rea-agents",
            details: { name: parsed.name },
          },
        });
        return;
      }
      const version = {
        name: typeof parsed.name === "string" ? parsed.name : undefined,
        version: typeof parsed.version === "string" ? parsed.version : undefined,
        runtime: parsed.runtime,
        platform: typeof parsed.platform === "string" ? parsed.platform : undefined,
      };
      finish({
        available: true,
        analysisProtocol: "unverified",
        command,
        version,
        message: version.version ? `REA CLI ${version.version} is available.` : "REA CLI is available.",
      });
    });
  });
}

function unavailableCompatibility(command: string, message: string): ReaCliCompatibilityReport {
  return {
    available: false,
    analysisProtocol: "unverified",
    command,
    message,
  };
}

function validateAnalyzeInput(input: ReaAnalyzeInput): void {
  if (!input || typeof input !== "object") {
    throw cliError("rea_cli_invalid_input", "REA analysis input is required", false);
  }
  if (typeof input.targetPath !== "string" || !input.targetPath.trim()) {
    throw cliError("rea_cli_invalid_input", "REA analysis target path is required", false);
  }
  if (typeof input.question !== "string" || !input.question.trim()) {
    throw cliError("rea_cli_invalid_input", "REA analysis question is required", false);
  }
}

function parseReaAnalyzeOutput(value: unknown): ReaAnalyzeOutput {
  const candidate = isRecord(value) && isRecord(value.output) ? value.output : value;
  if (!isRecord(candidate)) throw cliError("rea_cli_invalid_result", "REA CLI returned an invalid result", false);
  const actualSummary = isRecord(candidate.summary) ? candidate.summary : undefined;
  const actualNormalized = actualSummary && isRecord(actualSummary.normalized_result) ? actualSummary.normalized_result : undefined;
  const evidenceId = stringField(candidate, "evidenceId", "evidence_id") ?? stringField(actualSummary, "evidence_id", "evidenceId");
  if (!evidenceId) {
    throw cliError("rea_cli_invalid_result", "REA CLI result is missing evidenceId", false);
  }
  const directNormalizedResult = field(candidate, "normalizedResult", "normalized_result");
  const normalizedResult = directNormalizedResult !== undefined ? directNormalizedResult : actualSummary?.normalized_result;
  if (normalizedResult === undefined) {
    throw cliError("rea_cli_invalid_result", "REA CLI result is missing normalizedResult", false);
  }
  const coverage = field(candidate, "coverage") ?? actualNormalized?.coverage;
  if (!isRecord(coverage)) {
    throw cliError("rea_cli_invalid_result", "REA CLI result has invalid coverage", false);
  }
  const limitations = field(candidate, "limitations") ?? actualNormalized?.limitations ?? actualSummary?.limitations;
  const unknowns = field(candidate, "unknowns") ?? actualNormalized?.unknowns ?? actualSummary?.unknowns;
  if (!isStringArray(limitations) || !isStringArray(unknowns)) {
    throw cliError("rea_cli_invalid_result", "REA CLI result has invalid limitations or unknowns", false);
  }
  const actualProvider = actualSummary && isRecord(actualSummary.provider) ? actualSummary.provider : undefined;
  const provider = typeof candidate.provider === "string" ? candidate.provider : actualProvider
    ? stringField(actualProvider, "name", "id")
    : undefined;
  if (!provider) {
    throw cliError("rea_cli_invalid_result", "REA CLI result is missing provider", false);
  }
  const rawResult = field(candidate, "rawResultRef", "raw_result") ?? actualSummary?.raw_result;
  const providerVersion = stringField(candidate, "providerVersion", "provider_version") ?? stringField(actualProvider, "version");
  const actualIdentity = actualSummary && isRecord(actualSummary.subject) && isRecord(actualSummary.subject.identity) ? actualSummary.subject.identity : undefined;
  const targetDigest = stringField(candidate, "targetDigest", "target_digest") ?? stringField(actualIdentity, "sha256");
  return {
    evidenceId,
    normalizedResult,
    rawResult: rawResult === null ? undefined : rawResult,
    rawResultRef: typeof rawResult === "string" ? rawResult : undefined,
    coverage: coverage as Record<string, unknown>,
    limitations: limitations as string[],
    unknowns: unknowns as string[],
    provider,
    providerVersion,
    targetDigest,
  };
}

function parseReaCliOutput(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    const records = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).flatMap((line) => {
      try {
        return [JSON.parse(line) as unknown];
      } catch {
        return [];
      }
    });
    for (let index = records.length - 1; index >= 0; index -= 1) {
      const record = records[index];
      if (isRecord(record) && ("summary" in record || "error" in record || "output" in record)) return record;
    }
    throw new Error("REA CLI returned no JSON result");
  }
}

function readReaCliError(value: string): { code?: string; message?: string; details?: Record<string, unknown> } | undefined {
  try {
    const parsed: unknown = parseReaCliOutput(value);
    if (!isRecord(parsed)) return undefined;
    const candidate = isRecord(parsed.error) ? parsed.error : parsed;
    return {
      code: typeof candidate.code === "string" ? candidate.code : undefined,
      message: typeof candidate.message === "string" ? candidate.message : undefined,
      details: isRecord(candidate.details) ? candidate.details : undefined,
    };
  } catch {
    return undefined;
  }
}

function materializeReaCliArgs(args: readonly string[], input: ReaAnalyzeInput): string[] {
  const replacements: Record<string, string | undefined> = {
    "{targetPath}": input.targetPath,
    "{question}": input.question,
    "{provider}": input.provider,
    "{detail}": input.detail,
  };
  if (!args.some((arg) => arg.includes("{targetPath}"))) {
    throw cliError(
      "rea_cli_invalid_config",
      "REA CLI protocol requires an {targetPath} argument placeholder",
      false,
    );
  }
  return args.map((arg) => arg.replace(/\{targetPath\}|\{question\}|\{provider\}|\{detail\}/g, (token) => {
    const value = replacements[token];
    if (value === undefined) {
      throw cliError("rea_cli_invalid_config", `REA CLI argument placeholder ${token} has no value`, false);
    }
    return value;
  }));
}

function field(record: Record<string, unknown>, ...keys: readonly string[]): unknown {
  for (const key of keys) {
    if (key in record) return record[key];
  }
  return undefined;
}

function stringField(record: Record<string, unknown> | undefined, ...keys: readonly string[]): string | undefined {
  if (!record) return undefined;
  const value = field(record, ...keys);
  return typeof value === "string" && value ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function cliError(code: string, message: string, retryable: boolean, details?: Record<string, unknown>): ConnectorError {
  return new ConnectorError({ code, message, retryable, details });
}
