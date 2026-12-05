import { PlaneResourceStore } from "./resources.ts";

const resources = await new PlaneResourceStore({
  async getWorkspace() {
    return { id: "workspace-1", slug: "acme", name: "Acme" };
  },
  async listProjects() {
    return [{ id: "project-1", identifier: "DAILY", name: "Daily", description: "Demo project" }];
  },
  async listIssues() {
    return [{ id: "issue-1", projectId: "project-1", identifier: "DAILY-1", name: "Research", status: "in_progress", updatedAt: "2026-12-05T00:00:00.000Z" }];
  },
  async getIssue() {
    return { id: "issue-1", projectId: "project-1", identifier: "DAILY-1", name: "Research", description: "Detail", status: "in_progress", updatedAt: "2026-12-05T00:00:00.000Z" };
  },
}).load();

if (resources.workspace.slug !== "acme") throw new Error("Plane workspace mapping failed");
if (resources.projects[0]?.identifier !== "DAILY") throw new Error("Plane project mapping failed");

const workItems = await new PlaneResourceStore({
  async getWorkspace() { return {}; },
  async listProjects() { return []; },
  async listIssues() { return [{ id: "issue-1", projectId: "project-1", identifier: "DAILY-1", name: "Research", status: "in_progress", updatedAt: "2026-12-05T00:00:00.000Z" }]; },
  async getIssue() { return { id: "issue-1", projectId: "project-1", identifier: "DAILY-1", name: "Research", status: "in_progress", updatedAt: "2026-12-05T00:00:00.000Z" }; },
}).listWorkItems("project-1");
if (workItems[0]?.identifier !== "DAILY-1") throw new Error("Plane Work Item mapping failed");

const detail = await new PlaneResourceStore({
  async getWorkspace() { return {}; },
  async listProjects() { return []; },
  async listIssues() { return []; },
  async getIssue() { return { id: "issue-1", projectId: "project-1", identifier: "DAILY-1", name: "Research", description: "Detail", status: "in_progress", updatedAt: "2026-12-05T00:00:00.000Z" }; },
}).getWorkItem("project-1", "issue-1");
if (detail.description !== "Detail") throw new Error("Plane Work Item detail mapping failed");
