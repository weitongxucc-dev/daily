export function mcpUrl(value: string): string;
type Options = { signal?: AbortSignal; check?: () => void };
type Tool = { name: string; description: string; inputSchema: Record<string, unknown> };
export function useConnector(server: {url: string}, action: "list", params?: object, options?: Options): Promise<Tool[]>;
export function useConnector(server: {url: string}, action: "call", params: {tool: string; args: Record<string, unknown>}, options?: Options): Promise<string>;
