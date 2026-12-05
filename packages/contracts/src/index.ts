/** Shared domain contracts for the desktop problem-to-delivery workbench. */

export type Id = string;
export type ISODateTime = string;
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type IssueStatus =
  | 'backlog'
  | 'todo'
  | 'in_progress'
  | 'in_review'
  | 'awaiting_approval'
  | 'awaiting_client'
  | 'blocked'
  | 'failed'
  | 'done'
  | 'cancelled'
  | 'superseded';

export type RunStatus =
  | 'deferred'
  | 'queued'
  | 'dispatched'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'blocked'
  | 'superseded';

export type SquadExecutionStrategy = 'sequential' | 'parallel';
export type SquadRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'blocked' | 'superseded';

export type EvidenceStatus = 'captured' | 'normalized' | 'reviewed' | 'approved' | 'superseded' | 'archived';
export type SyncStatus = 'local' | 'queued' | 'syncing' | 'synced' | 'conflict';
export type ObservationType = 'observed' | 'calculated' | 'derived' | 'inferred' | 'estimated' | 'hypothesis' | 'unknown' | string;
export type ConnectorKind = 'api' | 'mcp' | 'cli' | 'file' | 'webhook' | 'database' | 'browser' | 'internal_network';

export interface SourceRef {
  id: Id;
  type: string;
  uri?: string;
  name?: string;
  digest?: string;
  location?: SourceLocation;
}

export interface SourceLocation {
  path?: string;
  line?: number;
  column?: number;
  page?: number;
  cell?: string;
  timestampStartMs?: number;
  timestampEndMs?: number;
  anchor?: string;
}

export interface Coverage {
  status: 'complete' | 'page' | 'partial' | 'unknown';
  examined?: number;
  total?: number;
  nextCursor?: string;
  exhausted?: boolean;
  scope?: string;
}

export interface Approval {
  required: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'not_required';
  approverId?: Id;
  decidedAt?: ISODateTime;
  reason?: string;
}

export interface Workspace {
  id: Id;
  name: string;
  description?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface Project {
  id: Id;
  workspaceId: Id;
  name: string;
  description?: string;
  stageIds: Id[];
  issueTypeIds: Id[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface Stage {
  id: Id;
  projectId: Id;
  name: string;
  position: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export type IssueFieldType = 'text' | 'long_text' | 'number' | 'select' | 'multi_select' | 'boolean' | 'date' | 'reference' | string;

export interface IssueFieldDefinition {
  id: Id;
  name: string;
  label: string;
  type: IssueFieldType;
  required: boolean;
  options?: string[];
}

export interface IssueType {
  id: Id;
  projectId: Id;
  name: string;
  description?: string;
  fieldDefinitions: IssueFieldDefinition[];
  completionCriteria: CompletionCriterion[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface Issue {
  id: Id;
  externalId?: string;
  projectId: Id;
  stageId?: Id;
  typeId: Id;
  title: string;
  description?: string;
  status: IssueStatus;
  priority?: 'low' | 'medium' | 'high' | 'urgent' | string;
  assigneeId?: Id;
  agentId?: Id;
  /** Agents explicitly bound to this Issue. `agentId` remains for single-agent compatibility. */
  agentIds?: Id[];
  squadId?: Id;
  problemId?: Id;
  parentIssueId?: Id;
  inputContextPackageIds: Id[];
  outputContextPackageIds: Id[];
  runIds: Id[];
  artifactIds: Id[];
  relationIds: Id[];
  completionCriteria: CompletionCriterion[];
  customFields: Record<string, JsonValue>;
  sync: SyncMetadata;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface CompletionCriterion {
  id: Id;
  description: string;
  kind: 'field' | 'evidence' | 'approval' | 'test' | 'external' | string;
  required: boolean;
}

export interface Agent {
  id: Id;
  name: string;
  description?: string;
  instructions: string;
  skillIds: Id[];
  connectorIds: Id[];
  knowledgeScope: KnowledgeScope;
  model?: ModelRef;
  runtimeId?: Id;
  budget?: Budget;
  approvalPolicy: ApprovalPolicy;
  access: 'owner_only' | 'workspace' | 'selected_members';
  version: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface SquadMember {
  agentId: Id;
  role: string;
  order: number;
}

export type SquadAgentBinding = SquadMember;

/** A reusable multi-agent assignment for one Issue. */
export interface Squad {
  id: Id;
  issueId: Id;
  members: SquadMember[];
  /** Optional denormalized member IDs for Issue assignment queries. */
  agentIds?: Id[];
  strategy: SquadExecutionStrategy;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/** One execution of a Squad. Child Agent Runs point back through `squadRunId`. */
export interface SquadRun {
  id: Id;
  issueId: Id;
  squadId?: Id;
  parentRunId?: Id;
  strategy: SquadExecutionStrategy;
  status: SquadRunStatus;
  childRunIds: Id[];
  /** The last known status for each child, retained for recovery before child Runs are loaded. */
  childRunStatuses: Record<Id, RunStatus>;
  /** Failure details for child Runs that could not complete. */
  childRunErrors: Record<Id, RunError>;
  summaryOutputEvidenceIds: Id[];
  idempotencyKey: string;
  retryCount: number;
  error?: RunError;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface KnowledgeScope {
  workspaceIds?: Id[];
  engagementIds?: Id[];
  projectIds?: Id[];
  issueIds?: Id[];
  sourceIds?: Id[];
  allowDynamicReferences: boolean;
}

export interface ModelRef {
  provider: string;
  model: string;
  temperature?: number;
  extra?: Record<string, JsonValue>;
}

export interface Budget {
  maxTokens?: number;
  maxCostCents?: number;
  maxDurationMs?: number;
  maxTurns?: number;
}

export interface ApprovalPolicy {
  default: 'none' | 'human' | 'rule';
  highRiskActions: string[];
  allowAgentToCreateIssues: boolean;
}

export interface Runtime {
  id: Id;
  name: string;
  kind: 'local' | 'container' | 'virtual_machine' | 'customer_vpc' | 'remote';
  status: 'offline' | 'available' | 'busy' | 'degraded' | 'disabled';
  capabilities: string[];
  projectPathAllowlist: string[];
  connectorAllowlist: Id[];
  networkPolicy?: NetworkPolicy;
  credentialPrincipal?: string;
  version?: string;
  lastHeartbeatAt?: ISODateTime;
}

export interface NetworkPolicy {
  mode: 'deny_all' | 'allowlist' | 'unrestricted';
  allowedHosts?: string[];
}

export interface Run {
  id: Id;
  issueId: Id;
  agentId?: Id;
  runtimeId?: Id;
  parentRunId?: Id;
  squadRunId?: Id;
  role?: string;
  sequence?: number;
  executionStrategy?: SquadExecutionStrategy;
  status: RunStatus;
  trigger: RunTrigger;
  inputContextDigest?: string;
  connectorCallIds: Id[];
  outputEvidenceIds: Id[];
  approval: Approval;
  idempotencyKey: string;
  retryCount: number;
  error?: RunError;
  startedAt?: ISODateTime;
  finishedAt?: ISODateTime;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface RunTrigger {
  kind: 'manual' | 'assignment' | 'mention' | 'workflow' | 'autopilot' | 'wakeup' | 'retry' | 'system';
  actorId?: Id;
  sourceId?: Id;
}

export interface RunError {
  code: string;
  message: string;
  retryable: boolean;
  details?: JsonValue;
}

export interface ConnectorCall {
  id: Id;
  runId: Id;
  connectorId: Id;
  capability: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  input: JsonValue;
  output?: JsonValue;
  evidenceIds: Id[];
  approval: Approval;
  startedAt?: ISODateTime;
  finishedAt?: ISODateTime;
  error?: RunError;
}

export interface Evidence {
  id: Id;
  sourceRef: SourceRef;
  capturedAt?: ISODateTime;
  producedAt: ISODateTime;
  content?: string;
  normalizedResult?: JsonValue;
  rawResultRef?: string;
  observationType: ObservationType;
  authority?: string;
  coverage: Coverage;
  limitations: string[];
  unknowns: string[];
  confidence?: number;
  digest: string;
  parentEvidenceIds: Id[];
  status: EvidenceStatus;
  createdBy?: Id;
  reviewedBy?: Id;
  sync: SyncMetadata;
}

export interface EvidenceBundle {
  id: Id;
  name: string;
  evidenceIds: Id[];
  sourceDigest?: string;
  provider?: string;
  providerVersion?: string;
  analysisProfile?: JsonValue;
  createdAt: ISODateTime;
  exportedAt?: ISODateTime;
  storageRef?: string;
}

export interface ContextPackage {
  id: Id;
  version: number;
  sourceIssueIds: Id[];
  /** Context Packages contributed by prior agent or issue analyses. */
  sourceContextPackageIds?: Id[];
  objective?: string;
  problemDefinition?: string;
  observations: Id[];
  evidenceRefs: Id[];
  hypotheses: Id[];
  findings: Finding[];
  contradictions: Contradiction[];
  /** Traceability for each conclusion assembled from one or more sources. */
  conclusionSources?: ConclusionSource[];
  /** The competing agent or Evidence positions represented in this package. */
  conflictingViews?: ConflictView[];
  /** Human review decisions for conflicts in this package. */
  conflictReviews?: ConflictReview[];
  constraints: string[];
  unresolvedQuestions: string[];
  recommendations: string[];
  confidence?: number;
  /** Ordered confidence changes, including changes made during conflict review. */
  confidenceHistory?: ConfidenceChange[];
  freshness: 'current' | 'review_recommended' | 'potentially_stale' | 'invalidated';
  status: 'draft' | 'in_review' | 'approved' | 'superseded' | 'archived';
  digest: string;
  createdBy: Id;
  reviewedBy?: Id;
  createdAt: ISODateTime;
}

export interface Deliverable {
  id: Id;
  issueId: Id;
  title: string;
  format: 'markdown';
  content: string;
  sourceContextPackageIds: Id[];
  status: 'draft' | 'in_review' | 'published' | 'archived';
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface Finding {
  id: Id;
  statement: string;
  evidenceIds: Id[];
  observationType: ObservationType;
  confidence?: number;
  agentId?: Id;
  runId?: Id;
}

export interface Contradiction {
  id: Id;
  statement: string;
  evidenceIds: Id[];
  resolution?: string;
  status: 'open' | 'resolved' | 'accepted_uncertainty';
  viewIds?: Id[];
  confidenceBefore?: number;
  confidenceAfter?: number;
  reviewStatus?: ConflictReviewStatus;
  reviewedBy?: Id;
  reviewedAt?: ISODateTime;
}

export type ConflictReviewStatus = 'open' | 'pending' | 'in_review' | 'resolved' | 'accepted_uncertainty';

/** A durable link from a Context Package conclusion to the sources that support it. */
export interface ConclusionSource {
  id: Id;
  conclusionId: Id;
  evidenceIds: Id[];
  contextPackageId?: Id;
  agentId?: Id;
  runId?: Id;
  rationale?: string;
}

/** One position supplied by an agent or source when a conclusion conflicts. */
export interface ConflictView {
  id: Id;
  conflictId: Id;
  statement: string;
  evidenceIds: Id[];
  agentId?: Id;
  runId?: Id;
  confidence?: number;
}

/** A human decision on a conflicting conclusion. */
export interface ConflictReview {
  id: Id;
  conflictId: Id;
  status: ConflictReviewStatus;
  reviewerId?: Id;
  reviewedAt?: ISODateTime;
  resolution?: string;
  selectedViewId?: Id;
  confidenceBefore?: number;
  confidenceAfter?: number;
}

/** A point-in-time confidence adjustment with its reason and actor. */
export interface ConfidenceChange {
  id: Id;
  previous?: number;
  next?: number;
  reason: string;
  actorId?: Id;
  occurredAt: ISODateTime;
  conflictId?: Id;
}

export interface Artifact {
  id: Id;
  kind: 'file' | 'document' | 'code' | 'branch' | 'commit' | 'pull_request' | 'report' | 'dataset' | 'external_change' | string;
  name: string;
  uri?: string;
  digest?: string;
  version?: string;
  sourceRunId?: Id;
  sourceIssueId?: Id;
  metadata?: Record<string, JsonValue>;
  createdAt: ISODateTime;
}

export interface Verification {
  id: Id;
  artifactId?: Id;
  issueId?: Id;
  kind: 'test' | 'review' | 'client_confirmation' | 'comparison' | 'rule' | string;
  status: 'pending' | 'passed' | 'failed' | 'inconclusive';
  summary: string;
  evidenceIds: Id[];
  createdAt: ISODateTime;
  completedAt?: ISODateTime;
}

export interface SyncMetadata {
  status: SyncStatus;
  version: number;
  lastSyncedAt?: ISODateTime;
  lastEventId?: string;
  conflictReason?: string;
}

export interface ConnectorDescriptor {
  id: Id;
  name: string;
  kind: ConnectorKind;
  capabilities: ConnectorCapability[];
  credentialPrincipal?: string;
  dataLocality: 'local' | 'remote' | 'customer_network' | 'mixed';
  runtimeRequirements: string[];
}

export interface ConnectorCapability {
  name: string;
  inputSchema: JsonValue;
  outputSchema: JsonValue;
  readWrite: 'read' | 'write' | 'read_write';
  producesEvidence: boolean;
  supportsPagination: boolean;
  supportsCancellation: boolean;
  requiresApproval: boolean;
}

export type DomainEvent =
  | { type: 'plane.issue.created'; eventId: string; entityId: Id; payload: Issue }
  | { type: 'plane.issue.updated'; eventId: string; entityId: Id; payload: Partial<Issue> }
  | { type: 'plane.issue.status.changed'; eventId: string; entityId: Id; payload: { status: IssueStatus; previousStatus?: IssueStatus } }
  | { type: 'run.queued' | 'run.dispatched' | 'run.started' | 'run.awaiting_approval' | 'run.completed' | 'run.failed' | 'run.cancelled'; eventId: string; entityId: Id; payload: { runId: Id; reason?: string } }
  | { type: 'run.retrying'; eventId: string; entityId: Id; payload: { runId: Id; retryCount: number; reason?: string } }
  | { type: 'squad.run.queued' | 'squad.run.started' | 'squad.run.resumed' | 'squad.run.completed' | 'squad.run.failed' | 'squad.run.cancelled'; eventId: string; entityId: Id; payload: { squadRunId: Id; reason?: string } }
  | { type: 'squad.run.retrying'; eventId: string; entityId: Id; payload: { squadRunId: Id; retryCount: number; reason?: string } }
  | { type: 'evidence.created' | 'evidence.approved' | 'evidence.superseded'; eventId: string; entityId: Id; payload: { evidenceId: Id } }
  | { type: 'github.branch.created' | 'github.pr.created' | 'github.ci.completed' | 'github.pr.merged'; eventId: string; entityId: Id; payload: { artifactId: Id } };

export function isIssueStatus(value: unknown): value is IssueStatus {
  return typeof value === 'string' && ['backlog', 'todo', 'in_progress', 'in_review', 'awaiting_approval', 'awaiting_client', 'blocked', 'failed', 'done', 'cancelled', 'superseded'].includes(value);
}

export function isRunStatus(value: unknown): value is RunStatus {
  return typeof value === 'string' && ['deferred', 'queued', 'dispatched', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'blocked', 'superseded'].includes(value);
}

export function isSquadExecutionStrategy(value: unknown): value is SquadExecutionStrategy {
  return value === 'sequential' || value === 'parallel';
}

export function isSquadRunStatus(value: unknown): value is SquadRunStatus {
  return typeof value === 'string' && ['queued', 'running', 'completed', 'failed', 'cancelled', 'blocked', 'superseded'].includes(value);
}

export function isEvidenceStatus(value: unknown): value is EvidenceStatus {
  return typeof value === 'string' && ['captured', 'normalized', 'reviewed', 'approved', 'superseded', 'archived'].includes(value);
}
