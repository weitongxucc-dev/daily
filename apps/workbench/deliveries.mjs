import { check } from "./model.mjs";

export function readDelivery(text) {
  let parsed;
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("```json")) {
    try {
      parsed = JSON.parse(trimmed.replace(/^```json\s*|\s*```$/g, ""));
    } catch {}
  }
  if (typeof parsed?.delivery !== "string" || !Array.isArray(parsed.files))
    return { body: text, files: [] };
  check(
    parsed.delivery.trim() && parsed.files.length <= 32,
    "交付说明为空或文件数量过多",
  );
  const paths = new Set();
  let size = 0;
  const files = parsed.files.map((item) => {
    check(
      typeof item?.path === "string" && typeof item.text === "string",
      "交付文件格式无效",
    );
    const path = item.path.normalize("NFC"),
      parts = path.split("/");
    check(
      path.length <= 160 &&
        parts.length <= 8 &&
        parts.every(
          (p) =>
            p.length &&
            p !== "." &&
            p !== ".." &&
            !p.startsWith(".") &&
            !/[<>:"\\|?*\x00-\x1f~]/.test(p) &&
            !/[. ]$/.test(p) &&
            !/^(con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p),
        ),
      "交付文件包含无效路径",
    );
    const key = path.toLowerCase();
    check(
      ![...paths].some(
        (existing) =>
          existing === key ||
          existing.startsWith(key + "/") ||
          key.startsWith(existing + "/"),
      ),
      "交付文件路径冲突",
    );
    paths.add(key);
    size += Buffer.byteLength(item.text);
    check(size <= 600000, "交付文件总大小超过限制");
    return { path, text: item.text };
  });
  const primaryFile = typeof parsed.primaryFile === "string" && parsed.primaryFile.normalize("NFC");
  return { body: parsed.delivery, files, ...(files.some((file) => file.path === primaryFile) && { primaryFile }) };
}
