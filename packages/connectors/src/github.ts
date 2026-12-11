import { createHash } from "node:crypto";
import {
  ConnectorError,
} from "./contracts.ts";
import type {
  ConnectorClient,
  ConnectorContext,
  ConnectorDefinition,
  ConnectorCallRequest,
  ConnectorCallResponse,
  EvidenceDraft,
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
  createBranch(input: { repository: string; branch: string; baseRef: string }, context?: ConnectorContext): Promise<GitHubBranch>;
  createPullRequest(input: {
    repository: string;
    title: string;
    body: string;
    head: string;
    base: string;
    draft?: boolean;
  }, context?: ConnectorContext): Promise<GitHubPullRequest>;
  findPullRequest?(input: { repository: string; head: string; base: string }, context: ConnectorContext): Promise<GitHubPullRequest | undefined>;
  getChecks(input: { repository: string; ref: string }, context?: ConnectorContext): Promise<unknown>;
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
        }, request.context);
        break;
      case "create_pull_request":
        output = await this.transport.createPullRequest({
          repository: String(input.repository),
          title: String(input.title),
          body: String(input.body ?? ""),
          head: String(input.head),
          base: String(input.base),
          draft: Boolean(input.draft),
        }, request.context);
        break;
      case "get_checks":
        output = await this.transport.getChecks({
          repository: String(input.repository),
          ref: String(input.ref),
        }, request.context);
        break;
      default:
        throw new ConnectorError({
          code: "capability_not_found",
          message: `GitHub capability not found: ${request.capability}`,
          retryable: false,
        });
    }
    const evidence = request.capability === "create_pull_request" || request.capability === "get_checks"
      ? [githubWriteEvidence(request, output)]
      : undefined;
    return { callId: request.context.idempotencyKey, output: output as TOutput, evidence };
  }

  async reconcile<TInput, TOutput>(request: ConnectorCallRequest<TInput>): Promise<ConnectorCallResponse<TOutput> | undefined> {
    if (request.capability !== "create_pull_request") return;
    const { repository, head, base } = request.input as Record<string, string>;
    const output = await this.transport.findPullRequest?.({ repository, head, base }, request.context);
    if (output) return { callId: request.context.idempotencyKey, output: output as TOutput, evidence: [githubWriteEvidence(request, output)] };
  }
}

function deliveryMarker(context: ConnectorContext): string {
  return "<!-- daily-delivery:" + createHash("sha256").update(context.idempotencyKey).digest("hex") + " -->";
}

function githubWriteEvidence(request: ConnectorCallRequest<unknown>, output: unknown): EvidenceDraft {
  const record = isGithubRecord(output) ? output : {};
  const sourceRef = typeof record.url === "string" && record.url ? record.url : `${request.context.idempotencyKey}:${request.capability}`;
  return {
    sourceRef,
    sourceType: request.capability === "get_checks" ? "github-checks" : "github-pull-request",
    observationType: "Observed",
    content: output,
    normalizedResult: output,
    coverage: { status: "complete", scope: request.capability },
    limitations: [],
    unknowns: [],
    provider: "github",
    providerVersion: definition.version,
  };
}

function isGithubRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

export interface GitHubWriteTransportOptions {
  httpClient: GitHubHttpClient | GitHubFetch;
  tokenProvider?: GitHubTokenProvider | GitHubTokenResolver;
  baseUrl?: string;
}

/** HTTP implementation for approved GitHub delivery actions. */
export class GitHubHttpTransport implements GitHubTransport {
  private readonly fetchImpl: GitHubFetch;
  private readonly tokenProvider?: GitHubTokenProvider | GitHubTokenResolver;
  private readonly baseUrl: string;

  constructor(options: GitHubWriteTransportOptions) {
    const client = options.httpClient;
    if (typeof client === "function") this.fetchImpl = client;
    else if (client.fetch) this.fetchImpl = client.fetch.bind(client);
    else if (client.request) this.fetchImpl = client.request.bind(client);
    else throw new Error("GitHub HTTP client must provide fetch or request.");
    this.tokenProvider = options.tokenProvider;
    this.baseUrl = (options.baseUrl ?? "https://api.github.com").replace(/\/$/, "");
  }

  async createBranch(input: { repository: string; branch: string; baseRef: string }, context?: ConnectorContext): Promise<GitHubBranch> {
    const repository = encodeRepository(input.repository);
    const base = await this.request<{ object?: { sha?: string } }>(`/repos/${repository}/git/ref/heads/${encodePath(input.baseRef)}`, { method: "GET" }, context);
    const sha = base.object?.sha;
    if (!sha) throw new ConnectorError({ code: "github_invalid_response", message: "GitHub base reference did not include a commit SHA.", retryable: false });
    const created = await this.request<{ ref?: string; object?: { sha?: string } }>(`/repos/${repository}/git/refs`, { method: "POST", body: JSON.stringify({ ref: `refs/heads/${input.branch}`, sha }) }, context);
    return { name: created.ref?.replace(/^refs\/heads\//, "") ?? input.branch, sha: created.object?.sha ?? sha };
  }

  async createPullRequest(input: { repository: string; title: string; body: string; head: string; base: string; draft?: boolean }, context?: ConnectorContext): Promise<GitHubPullRequest> {
    const response = await this.request<{ number: number; html_url?: string; url?: string; head?: { ref?: string }; base?: { ref?: string }; state?: "open" | "closed" }>(`/repos/${encodeRepository(input.repository)}/pulls`, {
      method: "POST",
      body: JSON.stringify({ title: input.title, body: context ? input.body + "\n\n" + deliveryMarker(context) : input.body, head: input.head, base: input.base, draft: input.draft ?? false }),
    }, context);
    return { number: response.number, url: response.html_url ?? response.url ?? "", head: response.head?.ref ?? input.head, base: response.base?.ref ?? input.base, state: response.state ?? "open" };
  }

  async findPullRequest(input: { repository: string; head: string; base: string }, context: ConnectorContext): Promise<GitHubPullRequest | undefined> {
    const owner = input.repository.split("/")[0];
    const head = input.head.includes(":") ? input.head : owner + ":" + input.head;
    const query = new URLSearchParams({ state: "all", head, base: input.base, per_page: "100" });
    const rows = await this.request<Array<{ body?: string; number: number; html_url: string; state: "open" | "closed" }>>(
      `/repos/${encodeRepository(input.repository)}/pulls?${query}`, { method: "GET" }, context);
    const matches = rows.filter(row => row.body?.trimEnd().endsWith(deliveryMarker(context)) && Number.isSafeInteger(row.number) && row.html_url);
    if (matches.length !== 1) return;
    const { number, html_url: url, state } = matches[0];
    return { number, url, state, head: input.head.split(":").at(-1)!, base: input.base };
  }

  async getChecks(input: { repository: string; ref: string }, context?: ConnectorContext): Promise<unknown> {
    return this.request<unknown>(`/repos/${encodeRepository(input.repository)}/commits/${encodePath(input.ref)}/check-runs`, { method: "GET" }, context);
  }

  private async request<T>(path: string, init: RequestInit, context?: ConnectorContext): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/vnd.github+json");
    headers.set("Content-Type", "application/json");
    headers.set("X-GitHub-Api-Version", "2022-11-28");
    const token = await this.resolveToken(context);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, headers, signal: context?.signal });
    } catch {
      throw new ConnectorError({ code: "github_network_error", message: "GitHub request failed before receiving a response.", retryable: true });
    }
    if (!response.ok) {
      const failure = await githubHttpError(response);
      if ([400, 401, 403, 404, 429].includes(response.status)) {
        throw new ConnectorError({ ...failure.shape, effect: "not_applied" });
      }
      throw failure;
    }
    try { return await response.json() as T; } catch { throw new ConnectorError({ code: "github_invalid_response", message: "GitHub returned an invalid JSON response.", retryable: false }); }
  }

  private async resolveToken(context?: ConnectorContext): Promise<string | undefined> {
    if (!this.tokenProvider || !context) return undefined;
    return typeof this.tokenProvider === "function" ? this.tokenProvider(context) : this.tokenProvider.getToken(context);
  }
}

/** A fetch-compatible function injected by the Runtime for GitHub reads. */
export interface GitHubFetch {
  (input: string, init?: RequestInit): Promise<Response>;
}

/** The Runtime owns the network implementation and can provide a mock in tests. */
export interface GitHubHttpClient {
  fetch?(input: string, init?: RequestInit): Promise<Response>;
  request?(input: string, init?: RequestInit): Promise<Response>;
}

/** Tokens are resolved at call time so credentials never become connector state. */
export interface GitHubTokenProvider {
  getToken(context: ConnectorContext): string | Promise<string | undefined>;
}

export type GitHubTokenResolver = (context: ConnectorContext) => string | Promise<string | undefined>;

export interface GitHubReadOnlyOptions {
  httpClient: GitHubHttpClient | GitHubFetch;
  tokenProvider?: GitHubTokenProvider | GitHubTokenResolver;
  baseUrl?: string;
  maxPages?: number;
}

export interface GitHubReadInput {
  repository?: string;
  owner?: string;
  repo?: string;
  path?: string;
  filePath?: string;
  ref?: string;
  state?: "open" | "closed" | "all";
  page?: number;
  perPage?: number;
  maxPages?: number;
}

export interface GitHubReadOutput {
  repository: string;
  items: unknown[];
  pages: number;
  truncated: boolean;
}

const readOnlyDefinition: ConnectorDefinition = {
  id: "github-readonly",
  name: "GitHub (read only)",
  kind: "github",
  version: "0.2.0",
  dataLocality: "remote",
  runtimeRequirements: ["github-token-or-app"],
  capabilities: [
    {
      name: "read_file",
      description: "Read a file from a GitHub repository.",
      access: "read",
      inputSchema: { type: "object", required: ["repository", "path"] },
      outputSchema: { type: "object", required: ["repository", "path"] },
      producesEvidence: true,
      supportsCancellation: true,
      supportsPagination: false,
      requiresApproval: false,
    },
    {
      name: "list_issues",
      description: "Read issues from a GitHub repository.",
      access: "read",
      inputSchema: { type: "object", required: ["repository"] },
      outputSchema: { type: "object", required: ["items"] },
      producesEvidence: true,
      supportsCancellation: true,
      supportsPagination: true,
      requiresApproval: false,
    },
    {
      name: "list_pull_requests",
      description: "Read pull requests from a GitHub repository.",
      access: "read",
      inputSchema: { type: "object", required: ["repository"] },
      outputSchema: { type: "object", required: ["items"] },
      producesEvidence: true,
      supportsCancellation: true,
      supportsPagination: true,
      requiresApproval: false,
    },
    {
      name: "list_commits",
      description: "Read commit records from a GitHub repository.",
      access: "read",
      inputSchema: { type: "object", required: ["repository"] },
      outputSchema: { type: "object", required: ["items"] },
      producesEvidence: true,
      supportsCancellation: true,
      supportsPagination: true,
      requiresApproval: false,
    },
  ],
};

type ReadCapability = "read_file" | "list_issues" | "list_pull_requests" | "list_commits";

interface GitHubPage<T> {
  items: T[];
  nextUrl?: string;
  pages: number;
  truncated: boolean;
}

/**
 * A read-only GitHub connector. It only sends GET requests and resolves the
 * token through the injected provider for each call.
 */
export class GitHubReadOnlyConnector implements ConnectorClient {
  private readonly fetchImpl: GitHubFetch;
  private readonly tokenProvider?: GitHubTokenProvider | GitHubTokenResolver;
  private readonly baseUrl: string;
  private readonly maxPages: number;

  constructor(options: GitHubReadOnlyOptions);
  constructor(httpClient: GitHubHttpClient | GitHubFetch, tokenProvider?: GitHubTokenProvider | GitHubTokenResolver, options?: Omit<GitHubReadOnlyOptions, "httpClient" | "tokenProvider">);
  constructor(
    optionsOrClient: GitHubReadOnlyOptions | GitHubHttpClient | GitHubFetch,
    tokenProvider?: GitHubTokenProvider | GitHubTokenResolver,
    options?: Omit<GitHubReadOnlyOptions, "httpClient" | "tokenProvider">,
  ) {
    const configured = typeof optionsOrClient === "object" && "httpClient" in optionsOrClient
      ? optionsOrClient
      : { ...options, httpClient: optionsOrClient, tokenProvider };
    const client = configured.httpClient;
    if (typeof client === "function") this.fetchImpl = client;
    else if (client.fetch) this.fetchImpl = client.fetch.bind(client);
    else if (client.request) this.fetchImpl = client.request.bind(client);
    else throw new Error("GitHub HTTP client must provide fetch or request.");
    this.tokenProvider = configured.tokenProvider;
    this.baseUrl = (configured.baseUrl ?? "https://api.github.com").replace(/\/$/, "");
    this.maxPages = clampInteger(configured.maxPages ?? 50, 1, 100);
  }

  describe(): ConnectorDefinition {
    return readOnlyDefinition;
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    return { ok: true, message: "GitHub read-only HTTP client is configured." };
  }

  async call<TInput, TOutput>(request: ConnectorCallRequest<TInput>): Promise<ConnectorCallResponse<TOutput>> {
    const capability = normalizeReadCapability(request.capability);
    if (!capability) {
      throw new ConnectorError({
        code: "capability_not_found",
        message: `GitHub read-only capability not found: ${request.capability}`,
        retryable: false,
      });
    }
    const input = request.input as GitHubReadInput;
    const repository = validateRepository(input.repository ?? (input.owner && input.repo ? `${input.owner}/${input.repo}` : undefined));
    const token = await this.resolveToken(request.context);
    if (capability === "read_file") {
      const path = requirePath(input.path ?? input.filePath);
      const url = this.url(`/repos/${encodeRepository(repository)}/contents/${encodePath(path)}`, input.ref ? { ref: input.ref } : undefined);
      const item = await this.requestJson<GitHubFileResponse>(url, request.context, token);
      const output = normalizeFile(repository, path, item);
      return this.response(request, output as unknown as TOutput, evidenceFor(request, capability, url, output, {
        scope: `${repository}/${path}`,
        status: "complete",
        examined: 1,
        exhausted: true,
      }));
    }

    const endpoint = capability === "list_issues"
      ? `/repos/${encodeRepository(repository)}/issues`
      : capability === "list_pull_requests"
        ? `/repos/${encodeRepository(repository)}/pulls`
        : `/repos/${encodeRepository(repository)}/commits`;
    const page = await this.readPages(endpoint, input, request.context, token, capability);
    const output: GitHubReadOutput = { repository, items: page.items, pages: page.pages, truncated: page.truncated };
    return this.response(request, output as unknown as TOutput, evidenceFor(request, capability, this.url(endpoint), output, {
      scope: repository,
      status: page.truncated ? "partial" : "complete",
      examined: page.items.length,
      exhausted: !page.truncated,
    }));
  }

  private async readPages(endpoint: string, input: GitHubReadInput, context: ConnectorContext, token: string | undefined, capability: ReadCapability): Promise<GitHubPage<unknown>> {
    const pageSize = clampInteger(input.perPage ?? 100, 1, 100);
    const maxPages = clampInteger(input.maxPages ?? this.maxPages, 1, 100);
    let nextUrl: string | undefined = this.url(endpoint, {
      state: capability === "list_commits" ? undefined : input.state ?? "all",
      page: String(Math.max(1, Math.floor(input.page ?? 1))),
      per_page: String(pageSize),
    });
    const items: unknown[] = [];
    let pages = 0;
    let truncated = false;
    while (nextUrl && pages < maxPages) {
      const page = await this.requestPage<unknown>(nextUrl, context, token);
      const pageItems = Array.isArray(page.data) ? page.data : [];
      const filtered = capability === "list_issues"
        ? pageItems.filter((item) => !isPullRequest(item))
        : pageItems;
      items.push(...filtered);
      pages += 1;
      nextUrl = extractNextLink(page.response);
      if (!nextUrl) break;
    }
    if (nextUrl) truncated = true;
    return { items, pages, nextUrl, truncated };
  }

  private async resolveToken(context: ConnectorContext): Promise<string | undefined> {
    if (!this.tokenProvider) return undefined;
    try {
      return typeof this.tokenProvider === "function"
        ? await this.tokenProvider(context)
        : await this.tokenProvider.getToken(context);
    } catch {
      throw new ConnectorError({ code: "github_token_error", message: "GitHub token could not be resolved.", retryable: false });
    }
  }

  private async requestJson<T>(url: string, context: ConnectorContext, token: string | undefined): Promise<T> {
    const page = await this.requestPage<T>(url, context, token);
    return page.data;
  }

  private async requestPage<T>(url: string, context: ConnectorContext, token: string | undefined): Promise<{ data: T; response: Response }> {
    if (context.signal?.aborted) {
      throw new ConnectorError({ code: "github_cancelled", message: "GitHub request was cancelled.", retryable: false });
    }
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, { method: "GET", headers, signal: context.signal });
    } catch {
      throw new ConnectorError({ code: "github_network_error", message: "GitHub request failed before receiving a response.", retryable: true });
    }
    if (!response.ok) throw await githubHttpError(response);
    try {
      return { data: await response.json() as T, response };
    } catch {
      throw new ConnectorError({ code: "github_invalid_response", message: "GitHub returned an invalid JSON response.", retryable: false });
    }
  }

  private url(path: string, query?: Record<string, string | undefined>): string {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) if (value !== undefined) url.searchParams.set(key, value);
    return url.toString();
  }

  private response<TOutput>(request: ConnectorCallRequest<unknown>, output: TOutput, evidence: EvidenceDraft): ConnectorCallResponse<TOutput> {
    return { callId: request.context.idempotencyKey, output, evidence: [evidence] };
  }
}

/** Compatibility aliases for callers that use a shorter read-only name. */
export const GitHubReadConnector = GitHubReadOnlyConnector;
export const GitHubReadonlyConnector = GitHubReadOnlyConnector;

interface GitHubFileResponse {
  name?: string;
  path?: string;
  sha?: string;
  size?: number;
  url?: string;
  html_url?: string;
  download_url?: string | null;
  content?: string;
  encoding?: string;
  type?: string;
}

function normalizeFile(repository: string, path: string, item: GitHubFileResponse): Record<string, unknown> {
  const encoded = item.content?.replace(/\s/g, "");
  let content: string | undefined;
  if (encoded && (item.encoding ?? "").toLowerCase() === "base64") {
    try { content = Buffer.from(encoded, "base64").toString("utf8"); } catch { content = item.content; }
  } else content = item.content;
  return {
    repository,
    path: item.path ?? path,
    name: item.name ?? path.split("/").pop(),
    sha: item.sha,
    size: item.size,
    type: item.type ?? "file",
    content,
    encoding: content === undefined ? item.encoding : "utf-8",
    url: item.html_url ?? item.url,
    downloadUrl: item.download_url ?? undefined,
  };
}

function evidenceFor(request: ConnectorCallRequest<unknown>, capability: ReadCapability, sourceRef: string, result: unknown, coverage: Record<string, unknown>): EvidenceDraft {
  const targetDigest = createHash("sha256").update(JSON.stringify(result)).digest("hex");
  const empty = typeof result === "object" && result !== null && "items" in result && Array.isArray((result as { items?: unknown[] }).items) && (result as { items: unknown[] }).items.length === 0;
  return {
    sourceRef,
    sourceType: `github-${capability}`,
    sourceLocation: typeof request.input === "object" && request.input !== null ? String((request.input as Record<string, unknown>).repository ?? "") : undefined,
    capturedAt: new Date().toISOString(),
    observationType: "Observed",
    content: result,
    normalizedResult: result,
    coverage,
    unknowns: empty ? ["No matching GitHub records were found."] : [],
    provider: "github",
    providerVersion: readOnlyDefinition.version,
    digest: targetDigest,
    targetDigest,
  };
}

function normalizeReadCapability(capability: string): ReadCapability | undefined {
  const aliases: Record<string, ReadCapability> = {
    read_file: "read_file",
    get_file: "read_file",
    get_repository_file: "read_file",
    read_repository_file: "read_file",
    repository_file: "read_file",
    list_issues: "list_issues",
    read_issues: "list_issues",
    list_issue: "list_issues",
    get_issues: "list_issues",
    issues: "list_issues",
    list_pull_requests: "list_pull_requests",
    read_pull_requests: "list_pull_requests",
    list_pull_request: "list_pull_requests",
    get_pull_requests: "list_pull_requests",
    pull_requests: "list_pull_requests",
    list_commits: "list_commits",
    read_commits: "list_commits",
    list_commit: "list_commits",
    get_commits: "list_commits",
    commits: "list_commits",
  };
  return aliases[capability];
}

function validateRepository(value: unknown): string {
  if (typeof value !== "string" || !/^[^/\s]+\/[^/\s]+$/.test(value)) throw new ConnectorError({ code: "github_invalid_repository", message: "GitHub repository must use the owner/name format.", retryable: false });
  return value;
}

function requirePath(value: unknown): string {
  if (typeof value !== "string" || !value || value.startsWith("/")) throw new ConnectorError({ code: "github_invalid_path", message: "GitHub file path is required.", retryable: false });
  return value;
}

function encodeRepository(repository: string): string {
  return repository.split("/").map(encodeURIComponent).join("/");
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

function clampInteger(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Math.floor(value)));
}

function isPullRequest(value: unknown): boolean {
  return typeof value === "object" && value !== null && "pull_request" in value;
}

function extractNextLink(response: Response): string | undefined {
  const link = response.headers.get("link");
  if (!link) return undefined;
  for (const part of link.split(",")) {
    const match = part.match(/<([^>]+)>;\s*rel="?next"?/i);
    if (match?.[1]) return match[1];
  }
  return undefined;
}

async function githubHttpError(response: Response): Promise<ConnectorError> {
  const status = response.status;
  const remaining = response.headers.get("x-ratelimit-remaining");
  const retryAfter = response.headers.get("retry-after");
  let rateLimitMessage = false;
  if (status === 403 && remaining !== "0" && retryAfter === null) {
    try {
      const body = await response.clone().json() as { message?: unknown };
      rateLimitMessage = typeof body.message === "string" && /rate limit|secondary rate/i.test(body.message);
    } catch {
      rateLimitMessage = false;
    }
  }
  const rateLimited = status === 429 || (status === 403 && (remaining === "0" || retryAfter !== null || rateLimitMessage));
  if (rateLimited) {
    const retryAfterMs = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : undefined;
    return new ConnectorError({ code: "github_rate_limited", message: "GitHub rate limit exceeded.", retryable: true, details: retryAfterMs === undefined ? undefined : { retryAfterMs } });
  }
  if (status === 401) return new ConnectorError({ code: "github_unauthorized", message: "GitHub rejected the supplied credentials.", retryable: false });
  if (status === 403) return new ConnectorError({ code: "github_permission_denied", message: "GitHub denied access to this resource.", retryable: false });
  if (status === 404) return new ConnectorError({ code: "github_not_found", message: "GitHub resource was not found.", retryable: false });
  return new ConnectorError({ code: `github_http_${status}`, message: "GitHub request failed.", retryable: status >= 500 });
}
