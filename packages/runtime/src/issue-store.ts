import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Id, Issue } from "../../contracts/src/index.ts";

interface IssueSnapshot {
  version: 1;
  issues: Issue[];
}

export class JsonFileIssueStore {
  private readonly issues = new Map<Id, Issue>();
  private readonly filePath: string;

  constructor(filePath: string, seed: readonly Issue[] = []) {
    this.filePath = filePath;
    if (existsSync(filePath)) {
      this.restore();
    } else {
      for (const issue of seed) this.issues.set(issue.id, cloneIssue(issue));
      if (seed.length > 0) this.persist();
    }
  }

  list(): readonly Issue[] {
    return [...this.issues.values()].map(cloneIssue);
  }

  get(id: Id): Issue | undefined {
    const issue = this.issues.get(id);
    return issue ? cloneIssue(issue) : undefined;
  }

  save(issue: Issue): Issue {
    this.issues.set(issue.id, cloneIssue(issue));
    this.persist();
    return cloneIssue(issue);
  }

  update(id: Id, patch: Partial<Issue>): Issue {
    const current = this.issues.get(id);
    if (!current) throw new Error(`Issue not found: ${id}`);
    const updated = { ...current, ...patch, id, updatedAt: new Date().toISOString() };
    this.issues.set(id, cloneIssue(updated));
    this.persist();
    return cloneIssue(updated);
  }

  private restore(): void {
    const snapshot = JSON.parse(readFileSync(this.filePath, "utf8")) as IssueSnapshot;
    if (snapshot.version !== 1 || !Array.isArray(snapshot.issues)) {
      throw new Error(`Unsupported Issue store snapshot: ${this.filePath}`);
    }
    for (const issue of snapshot.issues) this.issues.set(issue.id, cloneIssue(issue));
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify({ version: 1, issues: [...this.issues.values()] }, null, 2), "utf8");
    renameSync(temporaryPath, this.filePath);
  }
}

function cloneIssue(issue: Issue): Issue {
  return {
    ...issue,
    inputContextPackageIds: [...issue.inputContextPackageIds],
    outputContextPackageIds: [...issue.outputContextPackageIds],
    agentIds: issue.agentIds ? [...issue.agentIds] : undefined,
    runIds: [...issue.runIds],
    artifactIds: [...issue.artifactIds],
    relationIds: [...issue.relationIds],
    completionCriteria: issue.completionCriteria.map((criterion) => ({ ...criterion })),
    customFields: { ...issue.customFields },
    sync: { ...issue.sync },
  };
}
