import { randomUUID } from "node:crypto";

import { mcpUrl } from "../../packages/connectors/src/http-session.mjs";
import { registerTool, toolBinding } from "../../packages/connectors/src/registered-tool.ts";
import { McpConnectorRegistry } from "../../packages/connectors/src/mcp.ts";
export { useConnector } from "../../packages/connectors/src/http-session.mjs";

export function connectorCommand(space, op, p) {
  const rows = (space.connectors ??= []);
  if (op === "connector.bind" || op === "connector.toggle") {
    const server = rows.find((c) => c.id === p.id);
    if (!server) throw Error("MCP 服务已移除");
    const bindings = (server.bindings ??= []);
    if (op === "connector.toggle") {
      const existing = bindings.find((b) => b.id === p.binding);
      if (!existing || typeof p.enabled !== "boolean") throw Error("MCP 工具配置无效");
      existing.enabled = p.enabled;
      return existing.id;
    }
    if (!space.assistants.some((a) => a.id === p.assistant) || bindings.length >= 64)
      throw Error("请选择有效助手，每个服务最多配置 64 项");
    const binding = toolBinding({ id: "mcp:" + randomUUID(), name: server.name + " · " + p.tool,
      url: server.url, tool: p.tool, args: p.args, enabled: true });
    bindings.push({ ...binding, assistant: p.assistant });
    return binding.id;
  }
  if (op === "connector.remove") {
    const index = rows.findIndex((r) => r.id === p.id);
    if (index < 0) throw Error("连接不存在");
    return rows.splice(index, 1)[0].id;
  }
  if (op !== "connector.add") throw Error("未知连接操作");
  const url = mcpUrl(p.url);
  if (
    typeof p.name !== "string" ||
    !p.name.trim() ||
    p.name.length > 64 ||
    rows.length >= 32
  )
    throw Error("名称超长或连接数量达到上限");
  if (rows.some((r) => r.url === url)) throw Error("此服务已添加");
  const row = { id: randomUUID(), name: p.name.trim(), url: url };
  rows.push(row);
  return row.id;
}

export function reviewTool(space, id, assistant) {
  return space.connectors?.flatMap((c) => c.bindings || []).find((b) => b.id === id && b.assistant === assistant);
}

export async function callReviewTool(task, getSpace, signal) {
  const current = () => reviewTool(getSpace(), task.mcpBinding, task.assistant);
  const binding = current();
  if (!binding?.enabled) throw Error("MCP 工具已停用或移除");
  const registry = new McpConnectorRegistry();
  registerTool(registry, binding, current);
  const receipt = await registry.get(binding.id).call({ capability: binding.tool, input: binding.args,
    context: { workspaceId: getSpace().id, issueId: task.delegatedItem, runId: task.id, actorId: task.assistant,
      idempotencyKey: task.id + ":" + task.epoch, signal } });
  return { tool: binding.tool, name: binding.name,
    ...(/^[A-Za-z]{1,10}-\d{1,12}$/.test(binding.args?.ticket) && { ticket: binding.args.ticket }), epoch: task.epoch, callId: receipt.callId, text: receipt.output };
}
