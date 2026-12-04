import type { IProjectLite } from "../../../upstream/plane/packages/types/src/project/projects.ts";
import type { IWorkspaceLite } from "../../../upstream/plane/packages/types/src/workspace.ts";

export type PlaneProjectSummary = Pick<IProjectLite, "id" | "identifier" | "name"> & { description?: string };
export type PlaneWorkspaceSummary = IWorkspaceLite;

export interface PlaneResourceClient {
  getWorkspace(): Promise<Record<string, unknown>>;
  listProjects(): Promise<Array<{ id: string; identifier: string; name: string; description?: string }>>;
}

export class PlaneResourceStore {
  private readonly client: PlaneResourceClient;

  constructor(client: PlaneResourceClient) {
    this.client = client;
  }

  async load(): Promise<{ workspace: PlaneWorkspaceSummary; projects: PlaneProjectSummary[] }> {
    const [workspace, projects] = await Promise.all([this.client.getWorkspace(), this.client.listProjects()]);
    return {
      workspace: {
        id: String(workspace.id ?? ""),
        name: String(workspace.name ?? workspace.slug ?? "Plane workspace"),
        slug: String(workspace.slug ?? ""),
      },
      projects: projects.map((project) => ({
        id: project.id,
        identifier: project.identifier,
        name: project.name,
        description: project.description,
      })),
    };
  }
}
