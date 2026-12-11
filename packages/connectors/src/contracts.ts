export type ConnectorKind = "mcp" | "rea" | "github" | "file" | "custom";

export type ConnectorAccess = "read" | "write" | "read_write";

export interface ConnectorCapability {
  name: string;
  description: string;
  access: ConnectorAccess;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  producesEvidence: boolean;
  supportsCancellation: boolean;
  supportsPagination: boolean;
  requiresApproval: boolean;
}

export interface ConnectorDefinition {
  id: string;
  name: string;
  kind: ConnectorKind;
  version: string;
  dataLocality: "local" | "remote" | "hybrid";
  runtimeRequirements: string[];
  capabilities: ConnectorCapability[];
}

export interface ConnectorContext {
  workspaceId: string;
  engagementId?: string;
  issueId?: string;
  runId?: string;
  actorId: string;
  idempotencyKey: string;
  /** Agent execution metadata forwarded to a configured local or remote provider. */
  agent?: AgentExecutionContext;
  signal?: AbortSignal;
}

export interface AgentExecutionContext {
  id: string;
  name: string;
  instructions: string;
  model?: {
    provider: string;
    model: string;
    temperature?: number;
    extra?: Record<string, unknown>;
  };
  budget?: {
    maxTokens?: number;
    maxCostCents?: number;
    maxDurationMs?: number;
    maxTurns?: number;
  };
  approvalPolicy: {
    default: "none" | "human" | "rule";
    highRiskActions: string[];
    allowAgentToCreateIssues: boolean;
  };
}

export interface ConnectorCallRequest<TInput = unknown> {
  capability: string;
  input: TInput;
  context: ConnectorContext;
}

export interface EvidenceDraft {
  sourceRef: string;
  sourceType: string;
  sourceLocation?: string;
  capturedAt?: string;
  observationType:
    | "Observed"
    | "Calculated"
    | "Derived"
    | "Inferred"
    | "Estimated"
    | "Hypothesis"
    | "Unknown";
  content: unknown;
  normalizedResult?: unknown;
  rawResultRef?: string;
  coverage?: Record<string, unknown>;
  limitations?: string[];
  unknowns?: string[];
  provider?: string;
  providerVersion?: string;
  /** Digest of the normalized source result, when supplied by a connector. */
  digest?: string;
  targetDigest?: string;
}

export interface ConnectorCallResponse<TOutput = unknown> {
  callId: string;
  output: TOutput;
  evidence?: EvidenceDraft[];
  metadata?: Record<string, unknown>;
}

export interface ConnectorErrorShape {
  code: string;
  message: string;
  retryable: boolean;
  details?: Record<string, unknown>;
  /** The connector can prove that the write did not take effect. */
  effect?: "not_applied";
}

export interface ConnectorClient {
  describe(): ConnectorDefinition;
  health(): Promise<{ ok: boolean; message?: string }>;
  /** Look up the receipt for the same idempotency key without performing a write. */
  reconcile?<TInput, TOutput>(request: ConnectorCallRequest<TInput>): Promise<ConnectorCallResponse<TOutput> | undefined>;
  call<TInput, TOutput>(
    request: ConnectorCallRequest<TInput>,
  ): Promise<ConnectorCallResponse<TOutput>>;
}

export class ConnectorError extends Error {
  readonly shape: ConnectorErrorShape;

  constructor(shape: ConnectorErrorShape) {
    super(shape.message);
    this.name = "ConnectorError";
    this.shape = shape;
  }
}
