import type { TIssue, TBaseIssue } from "../../../upstream/plane/packages/types/src/issues/issue.ts";
import type { IProject } from "../../../upstream/plane/packages/types/src/project/projects.ts";
import type { IWorkspace } from "../../../upstream/plane/packages/types/src/workspace.ts";

export type PlaneIssue = TIssue;
export type PlaneBaseIssue = TBaseIssue;
export type PlaneProject = IProject;
export type PlaneWorkspace = IWorkspace;

export interface PlaneSourceIdentity {
  issueId: string;
  projectId?: string;
  workspaceId?: string;
}

export function getPlaneSourceIdentity(issue: PlaneIssue): PlaneSourceIdentity {
  return {
    issueId: issue.id,
    projectId: issue.project_id ?? undefined,
  };
}
