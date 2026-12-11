import assert from "node:assert/strict";
import { ConnectorError } from "./contracts.ts";
import { GitHubConnector, GitHubHttpTransport, GitHubReadOnlyConnector, type GitHubReadOutput } from "./github.ts";

const context = {
  workspaceId: "workspace-test",
  actorId: "user-test",
  idempotencyKey: "github-test-1",
};

function response(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

try {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const connector = new GitHubReadOnlyConnector({
    httpClient: {
      fetch: async (url, init) => {
        requests.push({ url, init });
        if (requests.length === 1) {
          return response([
            { id: 1, title: "issue" },
            { id: 2, title: "pull request", pull_request: { url: "https://example.test/pr/2" } },
          ], 200, { link: '<https://api.github.test/repos/acme/app/issues?page=2>; rel="next"' });
        }
        return response([{ id: 3, title: "issue 2" }]);
      },
    },
    baseUrl: "https://api.github.test",
    tokenProvider: { getToken: () => "secret-token" },
  });
  const result = await connector.call<unknown, GitHubReadOutput>({ capability: "list_issues", input: { repository: "acme/app" }, context });
  assert.equal(result.output.items.length, 2);
  assert.equal(result.output.pages, 2);
  assert.equal(result.evidence?.[0]?.sourceRef, "https://api.github.test/repos/acme/app/issues");
  assert.match(result.evidence?.[0]?.targetDigest ?? "", /^[a-f0-9]{64}$/);
  assert.equal(requests[0]?.init?.method, "GET");
  assert.equal((requests[0]?.init?.headers as Record<string, string>).Authorization, "Bearer secret-token");
  assert.equal(JSON.stringify(result).includes("secret-token"), false);

  const fileConnector = new GitHubReadOnlyConnector({
    httpClient: { fetch: async () => response({ path: "README.md", encoding: "base64", content: "SGVsbG8=" }) },
    tokenProvider: async () => undefined,
  });
  const fileResult = await fileConnector.call<unknown, Record<string, unknown>>({ capability: "read_file", input: { repository: "acme/app", path: "README.md" }, context });
  assert.equal(fileResult.output.content, "Hello");

  for (const [status, code, headers] of [
    [429, "github_rate_limited", { "retry-after": "2" }],
    [403, "github_permission_denied", {}],
    [404, "github_not_found", {}],
  ] as const) {
    const failing = new GitHubReadOnlyConnector({
      httpClient: { fetch: async () => response({ message: "failure" }, status, headers) },
      tokenProvider: { getToken: () => "do-not-leak" },
    });
    await assert.rejects(
      () => failing.call({ capability: "list_commits", input: { repository: "acme/app" }, context }),
      (error: unknown) => error instanceof ConnectorError
        && error.shape.code === code
        && !error.message.includes("do-not-leak")
        && !String(JSON.stringify(error.shape.details)).includes("do-not-leak"),
    );
  }

  const empty = new GitHubReadOnlyConnector({ httpClient: { fetch: async () => response([]) } });
  const emptyResult = await empty.call<unknown, GitHubReadOutput>({ capability: "list_pull_requests", input: { repository: "acme/app" }, context });
  assert.deepEqual(emptyResult.output.items, []);
  assert.deepEqual(emptyResult.evidence?.[0]?.unknowns, ["No matching GitHub records were found."]);
  assert.equal(emptyResult.evidence?.[0]?.coverage?.status, "complete");

  const writes: Array<{ url: string; init?: RequestInit }> = [];
  const writeTransport = new GitHubHttpTransport({
    baseUrl: "https://api.github.test",
    tokenProvider: { getToken: () => "write-secret" },
    httpClient: {
      fetch: async (url, init) => {
        writes.push({ url, init });
        if (writes.length === 1) return response({ object: { sha: "base-sha" } });
        if (writes.length === 2) return response({ ref: "refs/heads/feature", object: { sha: "feature-sha" } });
        return response({ number: 7, html_url: "https://github.test/acme/app/pull/7", head: { ref: "feature" }, base: { ref: "main" }, state: "open" });
      },
    },
  });
  const branch = await writeTransport.createBranch({ repository: "acme/app", branch: "feature", baseRef: "main" }, context);
  assert.equal(branch.sha, "feature-sha");
  const pullRequest = await writeTransport.createPullRequest({ repository: "acme/app", title: "Implement delivery", body: "Approved implementation", head: "feature", base: "main" }, context);
  assert.equal(pullRequest.number, 7);
  const writeConnector = new GitHubConnector(writeTransport);
  const writeResult = await writeConnector.call({ capability: "create_pull_request", input: { repository: "acme/app", title: "Implement delivery", body: "Approved implementation", head: "feature", base: "main" }, context });
  assert.equal(writeResult.evidence?.[0]?.sourceType, "github-pull-request");
  assert.equal(writes[1]?.init?.method, "POST");
  assert.equal((writes[1]?.init?.headers as Headers).get("Authorization"), "Bearer write-secret");
  assert.equal(String(writes[1]?.init?.body).includes("write-secret"), false);
  const savedBody = JSON.parse(String(writes.at(-1)?.init?.body)).body;
  const reads: string[] = [];
  const recovery = new GitHubConnector(new GitHubHttpTransport({ httpClient: async (url, init) => {
    assert.equal(init?.method, "GET");
    reads.push(url);
    return response([
      { body: "another delivery", number: 6, html_url: "https://github.test/acme/app/pull/6", state: "open" },
      { body: savedBody, number: 7, html_url: "https://github.test/acme/app/pull/7", state: "closed" },
    ]);
  } }));
  const request = { capability: "create_pull_request", input: { repository: "acme/app", head: "feature", base: "main" }, context };
  const recovered = await recovery.reconcile<unknown, { number: number }>(request);
  assert.equal(recovered?.output.number, 7);
  assert.equal(recovered?.evidence?.length, 1);
  assert.equal(new URL(reads[0]).searchParams.get("state"), "all");
  assert.equal(new URL(reads[0]).searchParams.get("head"), "acme:feature");
  assert.equal(await recovery.reconcile({ ...request, context: { ...context, idempotencyKey: "different" } }), undefined);

} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
