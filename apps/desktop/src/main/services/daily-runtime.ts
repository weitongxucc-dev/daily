import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { safeStorage } from "electron";
import { MockReaTransport, ReaConnector } from "../../../../../packages/connectors/src/rea.ts";
import { PlaneHttpClient, type PlaneProject } from "../../../../../packages/plane-adapter/src/http.ts";
import type { PlaneCurrentUser } from "../../../../../packages/plane-adapter/src/http.ts";
import { JsonFileRunStore } from "../../../../../packages/runtime/src/file-store.ts";
import { InMemoryEvidenceStore, SingleAgentRunCoordinator } from "../../../../../packages/runtime/src/coordinator.ts";
import { createQueuedRun } from "../../../../../packages/runtime/src/index.ts";

export interface PlaneConnectionInput {
  baseUrl: string;
  workspaceSlug: string;
  apiKey: string;
  projectId?: string;
}

export interface PlaneConnectionStatus {
  configured: boolean;
  baseUrl?: string;
  workspaceSlug?: string;
  projectId?: string;
  user?: PlaneCurrentUser;
  projects?: PlaneProject[];
  error?: string;
}

export interface DesktopRunInput {
  issueId: string;
  question: string;
  targetPath: string;
}

interface StoredConfig {
  baseUrl: string;
  workspaceSlug: string;
  projectId?: string;
  encryptedApiKey?: string;
}

export class DailyRuntimeService {
  private readonly configPath: string;
  private readonly runs: JsonFileRunStore;
  private readonly evidence = new InMemoryEvidenceStore();
  private readonly rea = new ReaConnector(new MockReaTransport());
  private readonly connectors = new Map([["rea", this.rea]]);
  private readonly coordinator: SingleAgentRunCoordinator;
  private plane?: PlaneHttpClient;
  private status: PlaneConnectionStatus = { configured: false };

  constructor(dataDirectory: string) {
    mkdirSync(dataDirectory, { recursive: true });
    this.configPath = path.join(dataDirectory, "plane-config.json");
    this.runs = new JsonFileRunStore(path.join(dataDirectory, "runs.json"));
    this.coordinator = new SingleAgentRunCoordinator(this.runs, this.evidence, this.connectors);
    this.restorePlaneConfig();
  }

  getConnectionStatus(): PlaneConnectionStatus {
    return { ...this.status, projects: this.status.projects ? [...this.status.projects] : undefined };
  }

  async connectPlane(input: PlaneConnectionInput): Promise<PlaneConnectionStatus> {
    validatePlaneUrl(input.baseUrl);
    if (!input.workspaceSlug.trim()) throw new Error("Plane workspace slug is required");
    if (!input.apiKey.trim()) throw new Error("Plane API key is required");
    const client = new PlaneHttpClient({
      baseUrl: input.baseUrl,
      workspaceSlug: input.workspaceSlug,
      apiKey: input.apiKey,
    });
    const user = await client.getCurrentUser();
    const projects = await client.listProjects();
    this.plane = client;
    this.status = {
      configured: true,
      baseUrl: input.baseUrl.replace(/\/$/, ""),
      workspaceSlug: input.workspaceSlug,
      projectId: input.projectId,
      user,
      projects,
    };
    this.persistPlaneConfig(input);
    return this.getConnectionStatus();
  }

  async startRun(input: DesktopRunInput) {
    const run = createQueuedRun({
      id: randomUUID(),
      issueId: input.issueId,
      agentId: "agent-investigator",
      idempotencyKey: `${input.issueId}:rea:${Date.now()}`,
      trigger: { kind: "manual", actorId: "desktop-user" },
    });
    return this.coordinator.execute({
      run,
      connectorId: "rea",
      capability: "analyze",
      input: { targetPath: input.targetPath, question: input.question },
      context: {
        workspaceId: this.status.workspaceSlug ?? "local-workspace",
        issueId: input.issueId,
        actorId: "desktop-user",
        idempotencyKey: run.idempotencyKey,
      },
      agentId: "agent-investigator",
    });
  }

  getRun(runId: string) {
    return this.runs.get(runId);
  }

  private restorePlaneConfig(): void {
    if (!existsSync(this.configPath)) return;
    const stored = JSON.parse(readFileSync(this.configPath, "utf8")) as StoredConfig;
    const apiKey = stored.encryptedApiKey && safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(Buffer.from(stored.encryptedApiKey, "base64"))
      : undefined;
    this.status = {
      configured: Boolean(apiKey),
      baseUrl: stored.baseUrl,
      workspaceSlug: stored.workspaceSlug,
      projectId: stored.projectId,
    };
    if (apiKey) {
      this.plane = new PlaneHttpClient({ baseUrl: stored.baseUrl, workspaceSlug: stored.workspaceSlug, apiKey });
    }
  }

  private persistPlaneConfig(input: PlaneConnectionInput): void {
    const stored: StoredConfig = {
      baseUrl: input.baseUrl.replace(/\/$/, ""),
      workspaceSlug: input.workspaceSlug,
      projectId: input.projectId,
      encryptedApiKey: safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(input.apiKey).toString("base64")
        : undefined,
    };
    writeFileSync(this.configPath, JSON.stringify(stored, null, 2), "utf8");
  }
}

function validatePlaneUrl(value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Plane URL is invalid");
  }
  const localDevelopmentHost = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && localDevelopmentHost)) {
    throw new Error("Plane URL must use HTTPS, except for local development");
  }
}
