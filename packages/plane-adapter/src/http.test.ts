import { PlaneHttpClient } from "./http.ts";

const calls: Array<{ url: string; init?: RequestInit }> = [];
const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
  calls.push({ url, init });
  if (url.endsWith("/users/me/")) {
    return new Response(JSON.stringify({ id: "user-1", email: "owner@example.com", display_name: "Owner" }), { status: 200 });
  }
  if (url.endsWith("/projects/")) {
    return new Response(JSON.stringify({ results: [{ id: "project-1", identifier: "DAILY", name: "Daily", description: "Demo" }] }), { status: 200 });
  }
  if (url.includes("/comments/upsert/") && init?.method === "POST") {
    return new Response(JSON.stringify({ id: "comment-1", work_item_id: "issue-1", comment_html: "<p>Daily completed</p>", comment_stripped: "Daily completed", created_at: "2026-12-05T00:00:00.000Z", external_id: "run-1", external_source: "daily" }), { status: 201 });
  }
  if (url.includes("/comments/") && (!init?.method || init.method === "GET")) {
    return new Response(JSON.stringify({ results: [{ id: "comment-1", work_item_id: "issue-1", comment_html: "<p>Existing</p>", comment_stripped: "Existing", created_at: "2026-12-05T00:00:00.000Z" }] }), { status: 200 });
  }
  if (url.includes("/work-items/") && init?.method === "POST") {
    return new Response(JSON.stringify({ id: "issue-1", project_id: "project-1", identifier: "DAILY-1", name: "Research", state_group: "unstarted", updated_at: "2026-12-04T00:00:00.000Z" }), { status: 201 });
  }
  if (url.includes("/work-items/") && init?.method === "PATCH") {
    return new Response(JSON.stringify({ id: "issue-1", project_id: "project-1", identifier: "DAILY-1", name: "Research updated", state_group: "started", updated_at: "2026-12-04T00:00:00.000Z" }), { status: 200 });
  }
  if (url.includes("/work-items/") && !url.includes("/work-items/?") && (!init?.method || init.method === "GET") && url.includes("?fields=all")) {
    return new Response(JSON.stringify({ id: "issue-1", project_id: "project-1", identifier: "DAILY-1", name: "Research detail", description_stripped: "Detail", state_group: "started", updated_at: "2026-12-04T00:00:00.000Z" }), { status: 200 });
  }
  return new Response(JSON.stringify({ results: [{ id: "issue-1", project_id: "project-1", identifier: "DAILY-1", name: "Research", state_group: "started", updated_at: "2026-12-04T00:00:00.000Z" }] }), { status: 200 });
};

const client = new PlaneHttpClient({
  baseUrl: "https://plane.example.com",
  workspaceSlug: "acme",
  apiKey: "secret",
  fetchImpl,
});

if ((await client.getCurrentUser()).displayName !== "Owner") throw new Error("current user mapping failed");
if ((await client.listProjects())[0]?.identifier !== "DAILY") throw new Error("project mapping failed");
if ((await client.listIssues("project-1"))[0]?.status !== "in_progress") throw new Error("issue state mapping failed");
if ((await client.getIssue("project-1", "issue-1")).description !== "Detail") throw new Error("issue detail mapping failed");
if ((await client.listComments("project-1", "issue-1"))[0]?.commentText !== "Existing") throw new Error("comment list mapping failed");
if ((await client.upsertComment({ projectId: "project-1", workItemId: "issue-1", commentHtml: "<p>Daily completed</p>", externalId: "run-1", externalSource: "daily" })).externalSource !== "daily") throw new Error("comment upsert mapping failed");

await client.createIssue({ projectId: "project-1", name: "Research", description: "Collect evidence" });
await client.updateIssue("issue-1", { projectId: "project-1", state: "In Progress" });

const writeCall = calls.find((call) => call.url.endsWith("/projects/project-1/work-items/") && call.init?.method === "POST");
const writeHeaders = new Headers(writeCall?.init?.headers);
if (writeHeaders.get("X-Api-Key") !== "secret") throw new Error("Plane API key header missing");
const body = JSON.parse(String(writeCall?.init?.body)) as Record<string, unknown>;
if (body.description_html !== "<p>Collect evidence</p>") throw new Error("description mapping failed");
if (!calls.some((call) => call.url.endsWith("/projects/project-1/work-items/issue-1/") && call.init?.method === "PATCH")) {
  throw new Error("update path failed");
}
