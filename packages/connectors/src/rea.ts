import {
  ConnectorError,
} from "./contracts.ts";
import type {
  ConnectorClient,
  ConnectorContext,
  ConnectorDefinition,
  ConnectorCallRequest,
  ConnectorCallResponse,
  EvidenceDraft,
  AgentExecutionContext,
} from "./contracts.ts";

export interface ReaAnalyzeInput {
  targetPath: string;
  question: string;
  provider?: string;
  detail?: "summary" | "complete";
  agent?: AgentExecutionContext;
}

export interface ReaAnalyzeOutput {
  evidenceId: string;
  normalizedResult: unknown;
  /** Complete REA `raw_result` when the producer includes one. */
  rawResult?: unknown;
  rawResultRef?: string;
  coverage: Record<string, unknown>;
  limitations: string[];
  unknowns: string[];
  provider: string;
  providerVersion?: string;
  targetDigest?: string;
}

export interface ReaTransport {
  analyze(input: ReaAnalyzeInput, context: ConnectorContext): Promise<ReaAnalyzeOutput>;
  health?(): Promise<{ ok: boolean; message?: string }>;
}

const definition: ConnectorDefinition = {
  id: "rea",
  name: "REA Reverse Engineering",
  kind: "rea",
  version: "0.1.0",
  dataLocality: "local",
  runtimeRequirements: ["rea-agents", "configured-analysis-provider"],
  capabilities: [
    {
      name: "analyze",
      description: "Analyze a local software artifact and return evidence.",
      access: "read",
      inputSchema: { type: "object", required: ["targetPath", "question"] },
      outputSchema: { type: "object", required: ["evidenceId", "coverage"] },
      producesEvidence: true,
      supportsCancellation: true,
      supportsPagination: true,
      requiresApproval: false,
    },
  ],
};

export class ReaConnector implements ConnectorClient {
  private readonly transport: ReaTransport;

  constructor(transport: ReaTransport) {
    this.transport = transport;
  }

  describe(): ConnectorDefinition {
    return definition;
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    if (this.transport.health) return this.transport.health();
    return { ok: true, message: "REA transport is configured by the local Runtime." };
  }

  async call<TInput, TOutput>(
    request: ConnectorCallRequest<TInput>,
  ): Promise<ConnectorCallResponse<TOutput>> {
    if (request.capability !== "analyze") {
      throw new ConnectorError({
        code: "capability_not_found",
        message: `REA capability not found: ${request.capability}`,
        retryable: false,
      });
    }

    const input = request.input as ReaAnalyzeInput;
    const result = await this.transport.analyze(
      { ...input, agent: request.context.agent ?? input.agent },
      request.context,
    );
    const evidence: EvidenceDraft = {
      sourceRef: result.evidenceId,
      sourceType: "software-analysis",
      sourceLocation: (request.input as ReaAnalyzeInput).targetPath,
      observationType: "Observed",
      content: result.normalizedResult,
      normalizedResult: result.normalizedResult,
      rawResultRef: result.rawResultRef,
      coverage: result.coverage,
      limitations: result.limitations,
      unknowns: result.unknowns,
      provider: result.provider,
      providerVersion: result.providerVersion,
      targetDigest: result.targetDigest,
    };

    return {
      callId: request.context.idempotencyKey,
      output: result as TOutput,
      evidence: [evidence],
    };
  }
}

export class MockReaTransport implements ReaTransport {
  async analyze(input: ReaAnalyzeInput): Promise<ReaAnalyzeOutput> {
    return {
      evidenceId: `ev_mock_${input.targetPath.replace(/[^a-z0-9]/gi, "_")}`,
      normalizedResult: {
        question: input.question,
        targetPath: input.targetPath,
        findings: ["mock analysis result"],
      },
      coverage: { status: "complete", scope: input.targetPath, exhausted: true },
      limitations: ["Mock transport does not inspect the target."],
      unknowns: ["No provider was executed."],
      provider: "mock-rea",
      providerVersion: "0.0.0",
    };
  }
}
