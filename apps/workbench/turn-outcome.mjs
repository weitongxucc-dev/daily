export function conversationIntent(text, previous) {
  const prompt = text.trim().replace(/^(?:请|麻烦)(?:你|帮我|帮忙)?\s*/u, "");
  if (previous === "draft" &&
      /^(?:(?:帮我|继续|再)\s*)?(?:补充|添加|删掉|调整|修改|重新|改一下|(?:把|将).{1,55}(?:改|润色|删|缩|补|加))/u.test(prompt))
    return "draft";
  return /^(?:(?:帮我|帮忙|直接)\s*)?(?:写|起草|撰写|创作|改写|重写|润色|扩写|续写|拟一|把.+(?:写成|改成|整理成)|(?:生成|制作|整理成).*(?:稿|文档|文章|报告|通知|邮件|计划|表格|文件))/u.test(prompt)
    ? "draft" : "answer";
}

export function turnEnvelope(text) {
  const value = text.trim();
  const fenced = /^\x60{3}(?:json)?\s*([\s\S]+?)\s*\x60{3}$/i.exec(value);
  try {
    const parsed = JSON.parse(fenced?.[1] || value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}

function unstructuredQuestion(text) {
  const value = text.trim();
  if (value.length > 460 || /^(?:\s*#{1,6}\s|.*[|][^-]+\|)/m.test(value)) return "";
  // Older providers sometimes ask directly after a short acknowledgement.
  // Require a request addressed to the reader AND an explicit missing input.
  const request = /(?:请(?:你|您)?(?:先)?(?:告诉我|提供|补充|确认|选择|发给我|贴出)|你(?:能|可以)否?提供|你希望(?:我|这篇|文档))/u;
  const input = /(?:原文|原稿|材料|主题|受众|用途|对象|篇幅|标题|内容|哪(?:一|个|份|篇|版))/u;
  const dependency = /(?:后|再|才能|之前|以便|需要|还缺|拿到|有了|吗[？?。]*$|[？?]$)/u;
  return request.test(value) && input.test(value) && dependency.test(value) ? value : "";
}

export function turnOutcome(task, body, envelope = turnEnvelope(body)) {
  if (typeof envelope?.handoff === "string" && envelope.handoff.trim())
    return { kind: "handoff", text: envelope.handoff.trim().slice(0, 900) };
  const question = envelope?.ask ?? envelope?.question ??
    (["ask", "clarification", "needs_input"].includes(envelope?.kind) ? envelope.text : undefined);
  if (typeof question === "string" && question.trim())
    return { kind: "clarification", text: question.trim().slice(0, 1200),
      options: [...new Set((Array.isArray(envelope.options) ? envelope.options : [])
        .filter(value => typeof value === "string" && value.trim()).map(value => value.trim().slice(0, 160)))].slice(0, 8) };
  const explicitFiles = typeof envelope?.delivery === "string" && Array.isArray(envelope.files);
  if ((!task.conversationWork && !task.teamOrigin) || explicitFiles) return { kind: "delivery", text: body };
  if (["answer", "draft"].includes(envelope?.kind) && typeof envelope.text === "string" && envelope.text.trim())
    return { kind: envelope.kind === "draft" ? "delivery" : "answer", text: envelope.text };
  const legacy = unstructuredQuestion(body);
  if (legacy) return { kind: "clarification", text: legacy, options: [] };
  return { kind: task.teamOrigin || task.turnIntent === "draft" ? "delivery" : "answer", text: body };
}
