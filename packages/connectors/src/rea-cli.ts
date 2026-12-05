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
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  maxOutputBytes?: number;
}

export type ReaCliConfig = ReaCliTransportOptions;

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const MAX_TIMEOUT_MS = 24 * 60 * 60 * 1000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

interface NormalizedReaCliTransportOptions {
  command: string;
  args: readonly string[];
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
      cwd: options.cwd,
      env: options.env,
      timeoutMs,
      maxOutputBytes,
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
    });
    const child = this.startProcess();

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
          finish(() =>
            reject(
              cliError("rea_cli_failed", "REA CLI exited with a non-zero status", true, {
                exitCode: code,
                signal: signal ?? undefined,
              }),
            ),
          );
          return;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(stdout);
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

      try {
        child.stdin.end(payload);
      } catch {
        finish(() => {
          terminate();
          reject(cliError("rea_cli_stdin_failed", "Unable to send input to the REA CLI", false));
        });
      }
    });
  }

  private startProcess(): ChildProcessWithoutNullStreams {
    const spawnOptions: SpawnOptions = {
      cwd: this.options.cwd,
      env: this.options.env ? { ...process.env, ...this.options.env } : process.env,
      detached: process.platform !== "win32",
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    };
    return spawn(this.options.command, [...this.options.args], spawnOptions) as ChildProcessWithoutNullStreams;
  }
}

/** Alias that makes the transport's CLI nature explicit for dependency injection. */
export const CliReaTransport = ReaCliTransport;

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
  if (typeof candidate.evidenceId !== "string" || !candidate.evidenceId) {
    throw cliError("rea_cli_invalid_result", "REA CLI result is missing evidenceId", false);
  }
  if (!("normalizedResult" in candidate)) {
    throw cliError("rea_cli_invalid_result", "REA CLI result is missing normalizedResult", false);
  }
  if (!isRecord(candidate.coverage)) {
    throw cliError("rea_cli_invalid_result", "REA CLI result has invalid coverage", false);
  }
  if (!isStringArray(candidate.limitations) || !isStringArray(candidate.unknowns)) {
    throw cliError("rea_cli_invalid_result", "REA CLI result has invalid limitations or unknowns", false);
  }
  if (typeof candidate.provider !== "string" || !candidate.provider) {
    throw cliError("rea_cli_invalid_result", "REA CLI result is missing provider", false);
  }
  for (const key of ["rawResultRef", "providerVersion", "targetDigest"] as const) {
    if (candidate[key] !== undefined && typeof candidate[key] !== "string") {
      throw cliError("rea_cli_invalid_result", `REA CLI result has invalid ${key}`, false);
    }
  }
  return candidate as unknown as ReaAnalyzeOutput;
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
