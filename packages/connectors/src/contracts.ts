export type ConnectorKind = "mcp" | "rea" | "github" | "plane" | "file" | "custom";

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
  signal?: AbortSignal;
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
}

export interface ConnectorClient {
  describe(): ConnectorDefinition;
  health(): Promise<{ ok: boolean; message?: string }>;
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
