import { PlaneResourceStore } from "./resources.ts";

const resources = await new PlaneResourceStore({
  async getWorkspace() {
    return { id: "workspace-1", slug: "acme", name: "Acme" };
  },
  async listProjects() {
    return [{ id: "project-1", identifier: "DAILY", name: "Daily", description: "Demo project" }];
  },
}).load();

if (resources.workspace.slug !== "acme") throw new Error("Plane workspace mapping failed");
if (resources.projects[0]?.identifier !== "DAILY") throw new Error("Plane project mapping failed");
