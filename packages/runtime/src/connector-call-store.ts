import { existsSync, readFileSync } from "node:fs";
import type { ConnectorCall, Id } from "../../contracts/src/index.ts";
import { writeJsonAtomic } from "./json-file.ts";
import { credentialValues, redactJson, redactText } from "./redaction.ts";

export interface ConnectorCallStore {
  save(call: ConnectorCall): ConnectorCall;
  listByRunId(runId: Id): readonly ConnectorCall[];
}

export function summarizeConnectorCall(call: ConnectorCall): ConnectorCall {
  const credentials = credentialValues([call.input, call.output ?? null, call.error?.details ?? null]);
  const summary = structuredClone(call);
  summary.input = redactJson(summary.input, credentials);
  if (summary.output !== undefined) summary.output = redactJson(summary.output, credentials);
  if (summary.error) {
    summary.error.message = redactText(summary.error.message, credentials);
    if (summary.error.details !== undefined) summary.error.details = redactJson(summary.error.details, credentials);
  }
  if (summary.approval.reason !== undefined) summary.approval.reason = redactText(summary.approval.reason, credentials);
  return summary;
}

export class InMemoryConnectorCallStore implements ConnectorCallStore {
  private readonly calls = new Map<Id, ConnectorCall>();

  save(call: ConnectorCall): ConnectorCall {
    const summary = summarizeConnectorCall(call);
    this.calls.set(call.id, summary);
    return structuredClone(summary);
  }

  listByRunId(runId: Id): readonly ConnectorCall[] {
    return this.snapshot().filter((call) => call.runId === runId);
  }

  snapshot(): ConnectorCall[] {
    return structuredClone([...this.calls.values()]);
  }
}

export class JsonFileConnectorCallStore implements ConnectorCallStore {
  private readonly memory = new InMemoryConnectorCallStore();
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    if (!existsSync(filePath)) return;
    const snapshot = JSON.parse(readFileSync(filePath, "utf8"));
    if (snapshot.version !== 1 || !Array.isArray(snapshot.calls)) {
      throw new Error(`Unsupported Connector Call snapshot: ${filePath}`);
    }
    for (const call of snapshot.calls as ConnectorCall[]) this.memory.save(call);
  }

  save(call: ConnectorCall): ConnectorCall {
    const summary = summarizeConnectorCall(call);
    const calls = this.memory.snapshot().filter((item) => item.id !== summary.id);
    writeJsonAtomic(this.filePath, { version: 1, calls: [...calls, summary] });
    return this.memory.save(summary);
  }

  listByRunId(runId: Id): readonly ConnectorCall[] {
    return this.memory.listByRunId(runId);
  }
}
