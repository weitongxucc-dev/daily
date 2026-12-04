import {
  ConnectorError,
} from "./contracts.ts";
import type {
  ConnectorClient,
  ConnectorContext,
  ConnectorDefinition,
  ConnectorCallRequest,
  ConnectorCallResponse,
} from "./contracts.ts";

export interface GitHubBranch {
  name: string;
  sha: string;
}

export interface GitHubPullRequest {
  number: number;
  url: string;
  head: string;
  base: string;
  state: "open" | "closed";
}

export interface GitHubTransport {
  createBranch(input: { repository: string; branch: string; baseRef: string }): Promise<GitHubBranch>;
  createPullRequest(input: {
    repository: string;
    title: string;
    body: string;
    head: string;
    base: string;
    draft?: boolean;
  }): Promise<GitHubPullRequest>;
  getChecks(input: { repository: string; ref: string }): Promise<unknown>;
}

const definition: ConnectorDefinition = {
  id: "github",
  name: "GitHub",
  kind: "github",
  version: "0.1.0",
  dataLocality: "remote",
  runtimeRequirements: ["github-token-or-app"],
  capabilities: [
    {
      name: "create_branch",
      description: "Create a branch from a base reference.",
      access: "write",
      inputSchema: { type: "object", required: ["repository", "branch", "baseRef"] },
      outputSchema: { type: "object" },
      producesEvidence: false,
      supportsCancellation: false,
      supportsPagination: false,
      requiresApproval: true,
    },
    {
      name: "create_pull_request",
      description: "Create a pull request for an implementation Issue.",
      access: "write",
      inputSchema: { type: "object", required: ["repository", "title", "head", "base"] },
      outputSchema: { type: "object" },
      producesEvidence: true,
      supportsCancellation: false,
      supportsPagination: false,
      requiresApproval: true,
    },
    {
      name: "get_checks",
      description: "Read CI checks for a branch or commit.",
      access: "read",
      inputSchema: { type: "object", required: ["repository", "ref"] },
      outputSchema: { type: "object" },
      producesEvidence: true,
      supportsCancellation: false,
      supportsPagination: true,
      requiresApproval: false,
    },
  ],
};

export class GitHubConnector implements ConnectorClient {
  private readonly transport: GitHubTransport;

  constructor(transport: GitHubTransport) {
    this.transport = transport;
  }

  describe(): ConnectorDefinition {
    return definition;
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    return { ok: true, message: "GitHub transport is configured by the Runtime." };
  }

  async call<TInput, TOutput>(
    request: ConnectorCallRequest<TInput>,
  ): Promise<ConnectorCallResponse<TOutput>> {
    const input = request.input as Record<string, unknown>;
    let output: unknown;
    switch (request.capability) {
      case "create_branch":
        output = await this.transport.createBranch({
          repository: String(input.repository),
          branch: String(input.branch),
          baseRef: String(input.baseRef),
        });
        break;
      case "create_pull_request":
        output = await this.transport.createPullRequest({
          repository: String(input.repository),
          title: String(input.title),
          body: String(input.body ?? ""),
          head: String(input.head),
          base: String(input.base),
          draft: Boolean(input.draft),
        });
        break;
      case "get_checks":
        output = await this.transport.getChecks({
          repository: String(input.repository),
          ref: String(input.ref),
        });
        break;
      default:
        throw new ConnectorError({
          code: "capability_not_found",
          message: `GitHub capability not found: ${request.capability}`,
          retryable: false,
        });
    }
    return { callId: request.context.idempotencyKey, output: output as TOutput };
  }
}

export class MockGitHubTransport implements GitHubTransport {
  private nextPullRequest = 1;

  async createBranch(input: { repository: string; branch: string; baseRef: string }): Promise<GitHubBranch> {
    return { name: input.branch, sha: `mock-${input.baseRef}` };
  }

  async createPullRequest(input: {
    repository: string;
    title: string;
    body: string;
    head: string;
    base: string;
    draft?: boolean;
  }): Promise<GitHubPullRequest> {
    const number = this.nextPullRequest++;
    return {
      number,
      url: `https://github.com/${input.repository}/pull/${number}`,
      head: input.head,
      base: input.base,
      state: "open",
    };
  }

  async getChecks(input: { repository: string; ref: string }): Promise<unknown> {
    return { repository: input.repository, ref: input.ref, status: "queued", checks: [] };
  }
}
