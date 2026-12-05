import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { safeStorage } from "electron";
import { MockReaTransport, ReaConnector } from "../../../../../packages/connectors/src/rea.ts";
import { PlaneHttpClient, type PlaneProject } from "../../../../../packages/plane-adapter/src/http.ts";
import type { PlaneComment } from "../../../../../packages/plane-adapter/src/types.ts";
import type { PlaneCurrentUser } from "../../../../../packages/plane-adapter/src/http.ts";
import { PlaneResourceStore } from "../../../../../packages/plane-reuse/src/resources.ts";
import { JsonFileRunStore } from "../../../../../packages/runtime/src/file-store.ts";
import { SingleAgentRunCoordinator } from "../../../../../packages/runtime/src/coordinator.ts";
import { ContextPackageBuilder } from "../../../../../packages/runtime/src/context.ts";
import { JsonFileContextPackageStore, JsonFileEvidenceStore } from "../../../../../packages/runtime/src/domain-store.ts";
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

export interface SolutionIssueInput {
  sourceIssueId: string;
  contextPackageId: string;
  title: string;
  projectId?: string;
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
  private readonly evidence: JsonFileEvidenceStore;
  private readonly contextPackages: JsonFileContextPackageStore;
  private readonly contextBuilder: ContextPackageBuilder;
  private readonly rea = new ReaConnector(new MockReaTransport());
  private readonly connectors = new Map([["rea", this.rea]]);
  private readonly coordinator: SingleAgentRunCoordinator;
  private plane?: PlaneHttpClient;
  private status: PlaneConnectionStatus = { configured: false };

  constructor(dataDirectory: string) {
    mkdirSync(dataDirectory, { recursive: true });
    this.configPath = path.join(dataDirectory, "plane-config.json");
    this.runs = new JsonFileRunStore(path.join(dataDirectory, "runs.json"));
    this.evidence = new JsonFileEvidenceStore(path.join(dataDirectory, "evidence.json"));
    this.contextPackages = new JsonFileContextPackageStore(path.join(dataDirectory, "context-packages.json"));
    this.contextBuilder = new ContextPackageBuilder(this.contextPackages);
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
    const resources = await new PlaneResourceStore(client).load();
    this.plane = client;
    this.status = {
      configured: true,
      baseUrl: input.baseUrl.replace(/\/$/, ""),
      workspaceSlug: input.workspaceSlug,
      projectId: input.projectId ?? resources.projects[0]?.id,
      user,
      projects: resources.projects,
    };
    this.persistPlaneConfig({ ...input, projectId: this.status.projectId });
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
    const result = await this.coordinator.execute({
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
    const contextPackage = this.contextBuilder.build({
      id: `context-${result.run.id}`,
      issueId: input.issueId,
      objective: input.question,
      evidence: result.evidence,
      createdBy: "agent-investigator",
      createdAt: new Date().toISOString(),
    });
    if (this.plane && this.status.projectId) {
      const workItem = await this.plane.getIssue(this.status.projectId, input.issueId);
      await this.plane.upsertComment({
        projectId: this.status.projectId,
        workItemId: workItem.id,
        commentHtml: `<p><strong>Daily Agent completed</strong></p><p>Captured ${result.evidence.length} evidence item(s).</p><p>Context Package: ${contextPackage.id}</p>`,
        access: "INTERNAL",
        externalId: result.run.id,
        externalSource: "daily",
      });
    }
    return { ...result, contextPackage };
  }

  getRun(runId: string) {
    return this.runs.get(runId);
  }

  getContextPackage(contextPackageId: string) {
    return this.contextPackages.get(contextPackageId);
  }

  async listPlaneIssues(projectId?: string) {
    if (!this.plane) throw new Error("Connect Plane before listing Work Items");
    const resolvedProjectId = projectId ?? this.status.projectId;
    if (!resolvedProjectId) throw new Error("A Plane project ID is required to list Work Items");
    return new PlaneResourceStore(this.plane).listWorkItems(resolvedProjectId);
  }

  async getPlaneIssue(issueId: string, projectId?: string) {
    if (!this.plane) throw new Error("Connect Plane before opening a Work Item");
    const resolvedProjectId = projectId ?? this.status.projectId;
    if (!resolvedProjectId) throw new Error("A Plane project ID is required to open a Work Item");
    return new PlaneResourceStore(this.plane).getWorkItem(resolvedProjectId, issueId);
  }

  async listPlaneComments(issueId: string, projectId?: string): Promise<PlaneComment[]> {
    if (!this.plane) throw new Error("Connect Plane before reading Work Item comments");
    const resolvedProjectId = projectId ?? this.status.projectId;
    if (!resolvedProjectId) throw new Error("A Plane project ID is required to read comments");
    const workItem = await this.plane.getIssue(resolvedProjectId, issueId);
    return this.plane.listComments(resolvedProjectId, workItem.id);
  }

  async addPlaneComment(issueId: string, text: string, projectId?: string): Promise<PlaneComment> {
    if (!this.plane) throw new Error("Connect Plane before adding a Work Item comment");
    const resolvedProjectId = projectId ?? this.status.projectId;
    if (!resolvedProjectId) throw new Error("A Plane project ID is required to add a comment");
    const trimmedText = text.trim();
    if (!trimmedText) throw new Error("Comment text is required");
    const workItem = await this.plane.getIssue(resolvedProjectId, issueId);
    return this.plane.upsertComment({
      projectId: resolvedProjectId,
      workItemId: workItem.id,
      commentHtml: `<p>${escapeHtml(trimmedText).replaceAll("\n", "<br>")}</p>`,
      access: "INTERNAL",
      externalId: randomUUID(),
      externalSource: "daily-user",
    });
  }

  async createSolutionIssue(input: SolutionIssueInput) {
    if (!this.plane) throw new Error("Connect Plane before creating a solution Issue");
    const projectId = input.projectId ?? this.status.projectId;
    if (!projectId) throw new Error("A Plane project ID is required for the solution Issue");
    const contextPackage = this.contextPackages.get(input.contextPackageId);
    if (!contextPackage) throw new Error(`Context Package not found: ${input.contextPackageId}`);
    return this.plane.createIssue({
      projectId,
      name: input.title,
      description: `Generated from Daily research Issue ${input.sourceIssueId}.\n\nContext Package: ${contextPackage.id}\nDigest: ${contextPackage.digest}`,
      externalId: contextPackage.id,
      externalSource: "daily",
      customFields: {
        daily_context_package_id: contextPackage.id,
        daily_source_issue_id: input.sourceIssueId,
      },
    });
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

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
