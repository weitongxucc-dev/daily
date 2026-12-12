// The adapters publish lifecycle descriptions. CLI arguments, transcripts and
// exception messages can contain customer data and are not presentation text.
const engineStep = /^(?:(?:Codex|Claude|Kimi) 完成本轮(?: · 输入 \d+、输出 \d+ token)?|Codex (?:开始本轮|已读取已提交的仓库文本|已查看仓库文件清单|已查询企业流程图谱)|Claude (?:已建立会话|已生成回复)|Kimi (?:开始生成回复|ACP 已连接|已建立会话|工具权限请求已拒绝)|(?:开始|完成 · |失败 · )(?:本地命令|搜索|工具调用|文件变更|任务清单))$/;
const started = /^宿主已开始执行 · (local|codex|claude|kimi|llamacpp|openai)$/;
const delivered = /^已交付第 (\d+) 稿，等待验收$/;

export function publicEventText(event) {
  switch (event.kind) {
    case "engine": return engineStep.test(event.body) ? event.body : "";
    case "error": return failureNotice(event.body);
    case "question": return "助手已请求人工处理";
    case "user": return "已收到补充要求";
    case "event": return event.body || "";
    default: return "";
  }
}

export const originalReplyFailed = "模型返回了未执行的工具指令，本轮没有生成核对稿。可在会话中重试。";
export const modelUnavailable = "所选模型不可用。请在会话的模型设置中更换模型，再继续执行。";
export const providerNotices = {
  auth: "鉴权失败，请在模型供应商设置中更换凭据",
  quota: "服务拒绝请求，可能已达限额或请求过快",
  timeout: "模型供应商超时，请稍后重试",
  unreachable: "无法连接模型供应商，请检查地址或网络",
  unavailable: "供应商或指定模型不可用，请检查模型与协议",
  listing: "服务未提供模型列表，可在设置中手动填入模型 ID",
  invalid: "供应商响应格式不受支持，请核对协议",
  revoked: "当前身份未获此模型调用授权，请重新选择",
  disabled: "供应商已停用，请在设置中启用",
  removed: "模型供应商已删除，请重新选择",
  rotated: "供应商端点或凭据已变更，请在新消息中重新选择模型",
};
const providerFailure = new Set(Object.values(providerNotices));

export function failureNotice(error = "") {
  if (providerFailure.has(error)) return error;
  if (error === originalReplyFailed) return error;
  if (error === modelUnavailable) return error;
  if (error === "MCP 工具已停用或移除") return error;
  if (error === "诊断服务未加载所选模型" || error === "诊断服务连接失败，请检查宿主上的 llama-server 和端口")
    return error;
  if (/本机未找到.*CLI/.test(error)) return "本机未找到所选引擎的 CLI，请安装并登录后继续执行。";
  if (/登录状态|authentication|unauthorized/i.test(error)) return "请检查引擎的登录状态与可用额度，再继续执行。";
  if (/超时|timed? ?out/i.test(error)) return "引擎响应超时，请确认连接后继续执行。";
  return "本次执行失败，可检查引擎连接或调整要求后继续执行。";
}

export function projectTaskEvents(task) {
  const events = (task.events || []).flatMap((event) => {
    const { id, at, kind, runEpoch } = event;
    const body = kind === "user" || kind === "question" ? event.body : publicEventText(event);
    return body ? [{ id, at, kind, body, ...(Number.isInteger(runEpoch) && { runEpoch }) }] : [];
  });
  return { ...task, events };
}

// Legacy sessions have no run id. Only join a delivery to an uninterrupted
// interval bounded by the host's own start and numbered completion events.
export function turnActivity(task, documents) {
  const turns = new Map(), history = [];
  let run;
  function release() {
    if (run) history.push(...run.entries);
    run = null;
  }
  (task.events || []).forEach((event, index) => {
    const text = publicEventText(event);
    if (!text) return;
    const entry = { index, at: event.at, text };
    if (event.kind === "event" && started.test(text)) {
      release();
      run = { epoch: event.runEpoch, entries: [entry] };
      return;
    }
    const ending = event.kind === "event" && delivered.exec(text);
    if (ending) {
      const doc = documents[Number(ending[1]) - 1];
      if (doc && run && (doc.runEpoch == null || doc.runEpoch === run.epoch)) {
        run.entries.push(entry);
        turns.set(doc.id, run.entries);
        run = null;
      } else {
        release();
        history.push(entry);
      }
    } else if (event.kind === "engine" && run) {
      run.entries.push(entry);
    } else {
      if (event.kind === "error" || event.kind === "question" ||
          /^(?:从第 \d+ 稿恢复|已暂停|上次宿主|授权失效)/.test(text)) release();
      history.push(entry);
    }
  });
  release();
  history.sort((a, b) => a.index - b.index);
  return { turns, history };
}

export function measuredRun(task, delivery) {
  if (!Number.isInteger(delivery.runEpoch)) return "";
  const run = task.usage?.find((row) => row.epoch === delivery.runEpoch && row.status === "completed");
  if (!run) return "";
  const parts = [];
  const requested = run.requestedModel ?? delivery.model;
  parts.push("配置模型 " + (requested === undefined ? "未记录" : requested || "引擎默认"));
  parts.push(run.reportedModel ? "实际模型 " + run.reportedModel : "实际模型未上报");
  const ms = Date.parse(run.finished) - Date.parse(run.started);
  if (Number.isFinite(ms) && ms >= 0) parts.push(ms < 1000 ? "用时不足 1 秒" : "用时 " + Math.round(ms / 1000) + " 秒");
  const counts = run.counts;
  if (counts && [counts.input, counts.output].every((n) => Number.isSafeInteger(n) && n >= 0))
    parts.push("输入 " + counts.input.toLocaleString("zh-CN") + " / 输出 " + counts.output.toLocaleString("zh-CN") + " token");
  else parts.push("用量未上报");
  return parts.join(" · ");
}
