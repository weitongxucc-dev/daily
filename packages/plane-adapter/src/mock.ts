import { IdempotencyLedger } from "./idempotency.ts";
import type {
  PlaneApiClient,
  PlaneIssue,
  PlaneIssueCreateInput,
  PlaneIssueUpdateInput,
  PlaneWebhookEvent,
} from "./types.ts";

export class MockPlaneClient implements PlaneApiClient {
  private readonly issues = new Map<string, PlaneIssue>();
  private sequence = 1;

  async listIssues(projectId: string): Promise<PlaneIssue[]> {
    return [...this.issues.values()].filter((issue) => issue.projectId === projectId);
  }

  async getIssue(projectId: string, issueId: string): Promise<PlaneIssue> {
    const issue = this.issues.get(issueId) ?? [...this.issues.values()].find((item) => item.projectId === projectId && item.identifier === issueId);
    if (!issue) throw new Error(`Plane issue not found: ${issueId}`);
    return issue;
  }

  async createIssue(input: PlaneIssueCreateInput): Promise<PlaneIssue> {
    const id = `issue-${this.sequence}`;
    const issue: PlaneIssue = {
      id,
      projectId: input.projectId,
      identifier: `DEMO-${this.sequence}`,
      name: input.name,
      description: input.description,
      status: input.status ?? "todo",
      customProperties: input.customProperties,
      updatedAt: new Date().toISOString(),
    };
    this.sequence += 1;
    this.issues.set(id, issue);
    return issue;
  }

  async updateIssue(issueId: string, input: PlaneIssueUpdateInput): Promise<PlaneIssue> {
    const current = this.issues.get(issueId);
    if (!current) throw new Error(`Plane issue not found: ${issueId}`);
    const { projectId: _projectId, ...changes } = input;
    const issue: PlaneIssue = { ...current, ...changes, updatedAt: new Date().toISOString() };
    this.issues.set(issueId, issue);
    return issue;
  }
}

export class PlaneWebhookProcessor {
  private readonly ledger: IdempotencyLedger;

  constructor(ledger = new IdempotencyLedger()) {
    this.ledger = ledger;
  }

  process(event: PlaneWebhookEvent): { accepted: boolean; reason: "new" | "duplicate" } {
    if (this.ledger.has(event.eventId)) {
      this.ledger.record(event.eventId, event.deliveryId);
      return { accepted: false, reason: "duplicate" };
    }
    this.ledger.record(event.eventId, event.deliveryId);
    return { accepted: true, reason: "new" };
  }

  get processedEventCount(): number {
    return this.ledger.size();
  }
}
