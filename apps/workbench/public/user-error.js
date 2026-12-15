export const uncertain = "暂时无法确认操作结果。请检查连接并先核对最新记录，避免重复提交。";
export function userError(error) {
  if (error instanceof SyntaxError || error instanceof TypeError || error?.code === "ECONNRESET") return uncertain;
  const text = String(error?.message || error || "").trim();
  if (/failed to fetch|networkerror|timed? ?out|ECONN|unexpected token|not valid json/i.test(text)) return uncertain;
  if (!/[\u3400-\u9fff]/.test(text) || text.length > 350 ||
      /[\n\r\\]|[a-z]:\/|\/(?:[^ /]+\/)|https?:|authorization|bearer|sk-[\w-]|(?:token|key|secret|密码|密钥|口令|令牌)\s*[=:：]|[a-z0-9_-]{36,}|<(?:html|!doctype)|(?:Error|Exception):/i.test(text))
    return "暂时无法完成操作。请核对最新记录和访问权限，必要时联系管理员。";
  return text;
}
export function parseEntry(text, hint) {
  try { return JSON.parse(text); } catch { throw Error(hint); }
}
