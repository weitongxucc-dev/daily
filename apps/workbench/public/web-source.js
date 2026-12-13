export const maxWebSources = 4;
export const webSourceLabel = { selection: "网页选段", link: "网页链接" };

export function readableWebUrl(value) {
  if (typeof value !== "string" || value.length > 2048 || /[\u0000-\u001f\u007f]/.test(value)) return "";
  let url;
  try { url = new URL(value); } catch { return ""; }
  return url.protocol === "https:" && !url.username && !url.password &&
    url.href.length <= 2048 ? url.href : "";
}

export function webSource(value) {
  if (!value || typeof value.kind !== "string" || !Object.hasOwn(webSourceLabel, value.kind)) return null;
  const { kind, title, text, capturedAt } = value;
  const url = readableWebUrl(value.url);
  if (!url || typeof title !== "string" || title.length > 300 || typeof text !== "string" ||
    text.length > 4000 || text.includes("\x00") ||
    (kind === "selection" ? !text.trim() : text !== "")) return null;
  const stamp = typeof capturedAt === "string" && capturedAt.length <= 27 && Date.parse(capturedAt);
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString() !== capturedAt) return null;
  return { kind, title: title.trim() || new URL(url).hostname, url, text, capturedAt };
}

export function sameWebSource(a, b) {
  return a.kind === b.kind && a.url === b.url && a.text === b.text;
}

export function mergeWebSources(current, additions) {
  const next = [...current];
  for (const source of additions) if (!next.some(prior => sameWebSource(prior, source))) next.push(source);
  return next;
}

export function webDraftKey({ channel, thread, reply }) {
  return "web-source:" + JSON.stringify([channel, thread || "", reply || ""]);
}
