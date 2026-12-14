const trustedHosts = new Map([
  ["api.deepseek.com", "deepseek"], ["api.openai.com", "openai"], ["api.anthropic.com", "anthropic"],
  ["generativelanguage.googleapis.com", "google"], ["api.moonshot.cn", "kimi"], ["api.moonshot.ai", "kimi"],
  ["dashscope.aliyuncs.com", "qwen"], ["dashscope-intl.aliyuncs.com", "qwen"], ["openrouter.ai", "openrouter"],
]);
const modelFamilies = new Map([
  ["anthropic", ["claude", /^claude(?:-|$)/i]], ["google", ["gemini", /^gemini(?:-|$)/i]],
  ["deepseek", ["deepseek", /^deepseek(?:-|$)/i]], ["openai", ["openai", /^(?:gpt-|o[1-9](?:-|$)|chatgpt-)/i]],
  ["kimi", ["kimi", /^(?:kimi|moonshot)(?:-|$)/i]], ["qwen", ["qwen", /^qwen/i]],
]);
const monoMarks = new Set(["anthropic", "openai", "opencode"]);
const marks = new Set(["daily", "anthropic", "claude", "claudecode", "codex", "deepseek", "gemini", "geminicli",
  "google", "kimi", "openai", "openrouter", "opencode", "qwen"]);
const engines = new Map(Object.entries({
  openai: ["直连 API", "daily"], codex: ["Codex", "codex"], claude: ["Claude Code", "claudecode"],
  kimi: ["Kimi Code", "kimi"], gemini: ["Gemini CLI", "geminicli"], opencode: ["OpenCode", "opencode"],
  local: ["本地归档", ""],
}));

export function engineIdentity(value) {
  const [label, mark] = engines.get(value) || [String(value || "引擎未提供"), ""];
  return { label, mark };
}

export function providerIdentity(value) {
  const url = typeof value?.endpoint === "string" && URL.parse(value.endpoint);
  const host = value?.providerHost || (url && url.host) || "";
  const https = url ? url.protocol === "https:" && !url.username && !url.password : value?.providerHttps;
  return { host, mark: https ? trustedHosts.get(host) || "" : "" };
}

export function modelIdentity(value) {
  const provider = providerIdentity(value);
  // An instance can advertise its own model IDs. Only authoritative hosts carry a brand mark.
  const [family, known] = modelFamilies.get(provider.mark) || [];
  const mark = known?.test(value?.modelId || "") ? family : "";
  return { mark, host: provider.host };
}

export function sourceIdentity(row, selection) {
  const scope = row?.providerAccess === "owner" ? "个人" : row?.providerAccess === "members" ? "空间共享" : "";
  const source = selection?.source || (row?.sources?.length === 1 ? row.sources[0] : "");
  const payer = source === "provider" ? "供应商计费" : source;
  return { scope, payer, label: [row?.providerName, scope].filter(Boolean).join(" · ") };
}

export function identityMark(mark, size = "trigger") {
  if (!marks.has(mark)) mark = "";
  if (!["trigger", "row", "manage"].includes(size)) size = "trigger";
  const file = mark === "daily" ? "/daily.svg" : mark ? "/model-icons/" + mark + ".svg" : "";
  return `<span class="model-identity model-identity-${size}${mark ? " has-brand" : ""}${monoMarks.has(mark) ? " model-identity-mono" : ""}" aria-hidden="true">${file ? `<img src="${file}" alt="">` : ""}</span>`;
}

if (typeof document !== "undefined") document.addEventListener("error", event => {
  const image = event.target;
  const identity = image?.parentElement;
  if (image?.localName !== "img" || !identity?.classList.contains("model-identity")) return;
  image.remove();
  identity.classList.remove("has-brand", "model-identity-mono");
}, true);
