// Keep only public lifecycle events. Raw CLI records can include file contents
// and tool arguments that do not belong in the shared workspace log.
import { modelUnavailable } from "./public/agent-turn.js";

export const unknownModel = /model_not_found|unknown[ _]model|invalid[ _]model|model.{0,80}(?:not found|does not exist|not available|unavailable)|模型不存在/i;

export function engineEvents(engine, report,measure=()=>{}, onText=()=>{}, onTool=()=>{}, toolNames=new Set()) {
  let tail = "",
    skipping = false,
    result,
    failed = false,
    rejectedModel = false;
  const maxLine = 2_000_000;
  const pendingTools = new Map();
  // Claude can emit a stream start, content blocks and an assistant record for
  // the same response. Keep IDs in this attempt's parser and report only the count.
  const responseIds = new Set();
  function observeResponse(message) {
    const id = message?.id;
    if (typeof id !== "string" || !id.trim() || id.length > 512 ||
        (message.role && message.role !== "assistant") || responseIds.has(id)) return;
    responseIds.add(id);
    measure({ responseCount: responseIds.size });
  }
  const steps = new Map([
    ["command_execution", "本地命令"],
    ["web_search", "搜索"],
    ["mcp_tool_call", "工具调用"],
    ["file_change", "文件变更"],
    ["todo_list", "任务清单"],
  ]);
  function usage(value) {
    const tokens = (key) =>
      Number.isSafeInteger(value?.[key]) && value[key] >= 0
        ? value[key]
        : undefined;
    const input = tokens("input_tokens"),
      output = tokens("output_tokens");
    return input !== undefined && output !== undefined
      ? " · 输入 " + input + "、输出 " + output + " token"
      : "";
  }
  function accept(line) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    if (!event || typeof event !== "object") return;
    if (engine === "codex") {
      if (event.type === "turn.started") report("Codex 开始本轮");
      const step = steps.get(event.item?.type);
      if (step && event.type === "item.started") report("开始" + step);
      if (step && event.type === "item.completed")
        report((event.item.status === "failed" ? "失败 · " : "完成 · ") + step);
      if (event.type === "turn.completed")
        report("Codex 完成本轮" + usage(event.usage));
    } else {
      const content = event.message?.content;
      if (Array.isArray(content) && ["assistant", "user"].includes(event.type)) {
        for (const part of content) {
          if (!part || typeof part !== "object") continue;
          if (event.type === "assistant" && part.type === "tool_use" && toolNames.has(part.name) &&
              typeof part.id === "string" && !pendingTools.has(part.id)) {
            pendingTools.set(part.id, part.name);
            onTool({ id: part.id, name: part.name, phase: "started" });
          } else if (event.type === "user" && part.type === "tool_result" && pendingTools.get(part.tool_use_id)) {
            const name = pendingTools.get(part.tool_use_id);
            pendingTools.set(part.tool_use_id, null);
            onTool({ id: part.tool_use_id, name, phase: part.is_error ? "failed" : "completed" });
          }
        }
      }
      // Only public assistant text. Never forward chain-of-thought, tool JSON or raw frames.
      if (event.type === "stream_event" && !event.parent_tool_use_id) {
        const frame = event.event;
        if (frame?.type === "message_start") {
          if (!event.isApiErrorMessage && !event.error) observeResponse(frame.message);
          onText("", true);
        }
        if (frame?.type === "content_block_delta" && frame.delta?.type === "text_delta" &&
            typeof frame.delta.text === "string") onText(frame.delta.text);
      }
      if (event.type === "system" && event.subtype === "init"){
        if(typeof event.model==="string")measure({model:event.model});
        report("Claude 已建立会话");
      }
      const assistant = event.type === "assistant" && !event.isApiErrorMessage && !event.error;
      if (assistant && !event.parent_tool_use_id) observeResponse(event.message);
      if (assistant && Array.isArray(content) && content.some(part => part?.type === "text")) {
        const model = event.message.model;
        if (typeof model === "string" && /^[\w./:-]{1,120}$/.test(model))
          measure({ model, fromResponse: true });
        report("Claude 已生成回复");
      }
      if (event.type === "result") {
        const u=event.usage,valid=n=>Number.isSafeInteger(n)&&n>=0;
        if(valid(u?.input_tokens)&&valid(u?.output_tokens)){
          const cached=u.cache_read_input_tokens??0,created=u.cache_creation_input_tokens??0;
          if(valid(cached)&&valid(created))measure({
            input:u.input_tokens+cached+created, output:u.output_tokens,
            ...(valid(u.cache_read_input_tokens) ? { cacheRead: cached } : {}),
            ...(valid(u.cache_creation_input_tokens) ? { cacheWrite: created } : {}),
          });
        }
        failed = event.is_error === true || event.subtype !== "success";
        if (failed) rejectedModel = unknownModel.test(String(event.result || "")) ||
          (Array.isArray(event.errors) && event.errors.some(e => typeof e === "string" && unknownModel.test(e)));
        if (!failed) {
          result = event.result;
          report("Claude 完成本轮" + usage(event.usage));
        }
      }
    }
  }
  function push(chunk) {
    const lines = chunk.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i],
        complete = i < lines.length - 1;
      if (!skipping) {
        if (tail.length + line.length <= maxLine) tail += line;
        else {
          skipping = true;
          tail = "";
        }
      }
      if (complete) {
        if (!skipping && tail) accept(tail);
        tail = "";
        skipping = false;
      }
    }
  }
  return {
    push,
    finish() {
      if (!skipping && tail) accept(tail);
      if (failed && rejectedModel) throw new Error(modelUnavailable);
      if (failed)
        throw new Error("Claude 未完成本轮，请检查引擎登录状态、网络或额度。");
      return result;
    },
  };
}
