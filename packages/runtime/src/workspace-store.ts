import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import type { Id, IssueFieldDefinition, IssueType, Project, Stage, Workspace } from "../../contracts/src/index.ts";

export interface WorkspaceSnapshot {
  version: 1;
  workspace: Workspace;
  projects: Project[];
  stages: Stage[];
  issueTypes: IssueType[];
}

export class JsonFileWorkspaceStore {
  private readonly filePath: string;
  private snapshot: WorkspaceSnapshot;

  constructor(filePath: string, seed: WorkspaceSnapshot) {
    this.filePath = filePath;
    this.snapshot = existsSync(filePath) ? readSnapshot(filePath) : cloneSnapshot(seed);
    if (!existsSync(filePath)) this.persist();
  }

  get(): WorkspaceSnapshot {
    return cloneSnapshot(this.snapshot);
  }

  listIssueTypes(projectId?: Id): IssueType[] {
    return this.snapshot.issueTypes
      .filter((issueType) => !projectId || issueType.projectId === projectId)
      .map(cloneIssueType);
  }

  createIssueType(input: { projectId: Id; name: string; description?: string; fieldDefinitions?: IssueFieldDefinition[]; completionCriteria?: IssueType["completionCriteria"] }): IssueType {
    const now = new Date().toISOString();
    const issueType: IssueType = {
      id: `issue-type-${randomUUID()}`,
      projectId: input.projectId,
      name: input.name.trim(),
      description: input.description?.trim(),
      fieldDefinitions: input.fieldDefinitions?.map((field) => ({ ...field })) ?? [],
      completionCriteria: input.completionCriteria?.map((criterion) => ({ ...criterion })) ?? [],
      createdAt: now,
      updatedAt: now,
    };
    this.snapshot.issueTypes.push(issueType);
    const project = this.snapshot.projects.find((item) => item.id === input.projectId);
    if (project) project.issueTypeIds.push(issueType.id);
    this.persist();
    return cloneIssueType(issueType);
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(this.snapshot, null, 2), "utf8");
    renameSync(temporaryPath, this.filePath);
  }
}

function readSnapshot(filePath: string): WorkspaceSnapshot {
  const snapshot = JSON.parse(readFileSync(filePath, "utf8")) as WorkspaceSnapshot;
  if (snapshot.version !== 1 || !snapshot.workspace || !Array.isArray(snapshot.projects) || !Array.isArray(snapshot.stages) || !Array.isArray(snapshot.issueTypes)) {
    throw new Error(`Unsupported Workspace snapshot: ${filePath}`);
  }
  return cloneSnapshot(snapshot);
}

function cloneSnapshot(snapshot: WorkspaceSnapshot): WorkspaceSnapshot {
  return {
    version: 1,
    workspace: { ...snapshot.workspace },
    projects: snapshot.projects.map((project) => ({ ...project, stageIds: [...project.stageIds], issueTypeIds: [...project.issueTypeIds] })),
    stages: snapshot.stages.map((stage) => ({ ...stage })),
    issueTypes: snapshot.issueTypes.map(cloneIssueType),
  };
}

function cloneIssueType(issueType: IssueType): IssueType {
  return {
    ...issueType,
    fieldDefinitions: issueType.fieldDefinitions.map((field) => ({ ...field, options: field.options ? [...field.options] : undefined })),
    completionCriteria: issueType.completionCriteria.map((criterion) => ({ ...criterion })),
  };
}
