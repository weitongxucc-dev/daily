import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  renameSync,
  writeFileSync,
  statSync,
  createReadStream,
} from "node:fs";
import { join, extname } from "node:path";

export const maxUpload = 24 * 1024 * 1024;
function pcmDuration(bytes) {
  let rate, length;
  for (let i = 12; i + 8 <= bytes.length;) {
    const type = bytes.toString("ascii", i, i + 4), size = bytes.readUInt32LE(i + 4);
    if (i + 8 + size > bytes.length) return;
    if (type === "fmt " && size >= 16 && [1, 3].includes(bytes.readUInt16LE(i + 8))) rate = bytes.readUInt32LE(i + 16);
    if (type === "data") length = size;
    i += size + 8 + size % 2;
  }
  if (rate && length) return length / rate;
}
function mimeOf(bytes, name) {
  const hex = bytes.subarray(0, 12).toString("hex"),
    prefix = bytes.subarray(0, 12).toString("ascii");
  if (hex.startsWith("89504e470d0a1a0a")) return "image/png";
  if (hex.startsWith("ffd8ff")) return "image/jpeg";
  if (/^GIF8[79]a/.test(prefix)) return "image/gif";
  if (prefix.startsWith("RIFF") && prefix.endsWith("WEBP")) return "image/webp";
  if (prefix.startsWith("RIFF") && prefix.endsWith("WAVE")) return "audio/wav";
  if (prefix.startsWith("ID3") || hex.startsWith("fffb")) return "audio/mpeg";
  if (prefix.slice(4, 8) === "ftyp" && extname(name).toLowerCase() === ".mp4")
    return "video/mp4";
  if (prefix.startsWith("%PDF-")) return "application/pdf";
  return "application/octet-stream";
}
export async function receiveMedia(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxUpload) throw new Error("附件最多 24 MiB");
    chunks.push(chunk);
  }
  if (!size) throw new Error("文件为空");
  return Buffer.concat(chunks);
}
export function mediaName(rawName) {
  const title = String(rawName || "")
    .trim()
    .split(/[\\/]/)
    .at(-1);
  if (!title || title.length > 120 || /[\x00-\x1f]/.test(title))
    throw new Error("文件名无效");
  return title;
}
export function saveMedia(folder, bytes, rawName) {
  const title = mediaName(rawName);
  const sha = createHash("sha256").update(bytes).digest("hex"),
    mime = mimeOf(bytes, title);
  const dir = join(folder, "blobs");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, sha);
  if (!existsSync(path)) {
    const tmp = join(dir, randomUUID() + ".part");
    writeFileSync(tmp, bytes, { flag: "wx", mode: 0o600, flush: true });
    renameSync(tmp, path);
  }
  return {
    id: randomUUID(),
    title,
    created: new Date().toISOString(),
    body: "附件 " + title + "（" + mime + "，" + bytes.length + " 字节）。",
    blob: { sha, size: bytes.length, mime, ...(mime === "audio/wav" && { duration: pcmDuration(bytes) }) },
  };
}
export function streamMedia(folder, req, res, doc, download) {
  if (!/^[0-9a-f]{64}$/.test(doc.blob.sha)) throw new Error("附件标识无效");
  const path = join(folder, "blobs", doc.blob.sha),
    size = statSync(path).size;
  const inline = /^(image\/|audio\/|video\/|application\/pdf$)/.test(
    doc.blob.mime,
  );
  res.setHeader("Content-Type", doc.blob.mime);
  res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader(
    "Content-Disposition",
    (download || !inline ? "attachment" : "inline") +
      "; filename*=UTF-8''" +
      encodeURIComponent(doc.title).replaceAll("'", "%27"),
  );
  let start = 0,
    end = size - 1,
    status = 200;
  if (req.headers.range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (!m || (!m[1] && !m[2]))
      return res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    end = m[1] && m[2] ? Math.min(end, Number(m[2])) : end;
    if (!Number.isSafeInteger(start) || start > end || start < 0)
      return res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
    status = 206;
    res.setHeader("Content-Range", "bytes " + start + "-" + end + "/" + size);
  }
  res.writeHead(status, { "Content-Length": end - start + 1 });
  const file = createReadStream(path, { start, end });
  res.on("close", () => file.destroy());
  file.on("error", () => res.destroy());
  file.pipe(res);
}
