import {
  ConnectorClient,
  ConnectorContext,
  ConnectorDefinition,
  ConnectorError,
  ConnectorCallRequest,
  ConnectorCallResponse,
} from "./contracts";

export interface McpTransport {
  request<TOutput>(
    method: string,
    params: Record<string, unknown>,
    context: ConnectorContext,
  ): Promise<TOutput>;
  close?(): Promise<void>;
}

export class McpConnector implements ConnectorClient {
  constructor(
    private readonly definition: ConnectorDefinition,
    private readonly transport: McpTransport,
  ) {}

  describe(): ConnectorDefinition {
    return this.definition;
  }

  async health(): Promise<{ ok: boolean; message?: string }> {
    try {
      await this.transport.request("tools/list", {}, {
        workspaceId: "health-check",
        actorId: "system",
        idempotencyKey: `health:${this.definition.id}`,
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }

  async call<TInput, TOutput>(
    request: ConnectorCallRequest<TInput>,
  ): Promise<ConnectorCallResponse<TOutput>> {
    const capability = this.definition.capabilities.find(
      (item) => item.name === request.capability,
    );
    if (!capability) {
      throw new ConnectorError({
        code: "capability_not_found",
        message: `MCP capability not found: ${request.capability}`,
        retryable: false,
      });
    }

    try {
      const output = await this.transport.request<TOutput>(
        request.capability,
        request.input as Record<string, unknown>,
        request.context,
      );
      return { callId: request.context.idempotencyKey, output };
    } catch (error) {
      throw new ConnectorError({
        code: "mcp_request_failed",
        message: error instanceof Error ? error.message : String(error),
        retryable: true,
        details: { capability: request.capability },
      });
    }
  }
}

export class MockMcpTransport implements McpTransport {
  constructor(private readonly responses: Record<string, unknown> = {}) {}

  async request<TOutput>(method: string): Promise<TOutput> {
    if (!(method in this.responses)) {
      throw new Error(`Mock MCP method has no response: ${method}`);
    }
    return this.responses[method] as TOutput;
  }
}
