import { spawn } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { textPatch } from "./review.mjs";

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const hash = (body) => createHash("sha256").update(body).digest("hex");
function launchNotepad(path) {
  if (process.platform !== "win32") throw Error("系统审稿仅适用于 Windows");
  return new Promise((ok, fail) => {
    const child = spawn(
      join(process.env.SystemRoot, "System32", "notepad.exe"),
      [path],
      { stdio: "ignore", detached: true },
    );
    child.once("error", fail);
    child.once("spawn", () => {
      child.unref();
      ok();
    });
  });
}
export function createWinReview(
  root,
  { readDoc, saveDoc, launch = launchNotepad },
) {
  const previews = new Map();
  let grant;
  function context(space, id) {
    if (!uuid.test(space) || !uuid.test(id)) throw Error("无效的资料编号");
    const dir = join(root, space + "-" + id);
    return { dir, meta: join(dir, "review.json"), key: space + ":" + id };
  }
  function load(c) {
    if (!existsSync(c.meta)) return null;
    const record = JSON.parse(readFileSync(c.meta, "utf8"));
    if (!uuid.test(record.draft) || !Number.isSafeInteger(record.baseRevision))
      throw Error("审稿记录无效");
    return record;
  }
  function persist(c, r) {
    writeFileSync(c.meta + ".tmp", JSON.stringify(r), {
      mode: 0o600,
      flush: true,
    });
    renameSync(c.meta + ".tmp", c.meta);
  }
  function path(c, r) {
    return join(c.dir, "Daily-review-" + r.draft + ".txt");
  }
  function read(c, r) {
    const file = path(c, r),
      stat = lstatSync(file);
    if (!stat.isFile() || stat.size > 800004)
      throw Error("审稿文件过大或已被替换");
    const bytes = readFileSync(file);
    const body = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (body.length > 200000 || body.includes("\0"))
      throw Error("草稿需要 UTF-8 文本，最多 200000 字");
    return body;
  }
  async function openCopy(space, id, d) {
      const c = context(space, id),
        revision = d.revision || 1;
      mkdirSync(c.dir, { recursive: true });
      let r = load(c);
      if (
        !r ||
        (r.baseRevision !== revision && hash(read(c, r)) === r.baseHash)
      ) {
        r = {
          draft: randomUUID(),
          baseRevision: revision,
          baseHash: hash(d.body),
        };
        writeFileSync(path(c, r), d.body, {
          encoding: "utf8",
          mode: 0o600,
          flag: "wx",
        });
        persist(c, r);
      }
      await launch(path(c, r));
      return { base: r.baseRevision };
  }
  return {
    async open(space, id) {
      return openCopy(space, id, await readDoc(space, id));
    },
    async grantRead(space, id, channel, reply) {
      const ticket = { token: randomUUID(), until: Date.now() + 120000 };
      grant = ticket;
      try {
        const doc = await readDoc(space, id, { channel, reply });
        if (grant !== ticket || Date.now() >= ticket.until) throw Error("授权已结束");
        const { base } = await openCopy(space, id, doc);
        if (grant !== ticket || Date.now() >= ticket.until || base !== (doc.revision || 1))
          throw Error("授权已结束或原稿已变，请重新打开");
        Object.assign(ticket, { space, id, channel, reply, base, digest: hash(doc.body) });
        return { token: ticket.token, until: ticket.until, base };
      } catch (error) {
        if (grant === ticket) grant = undefined;
        throw error;
      }
    },
    revokeRead(token) {
      if (!token || grant?.token === token) grant = undefined;
    },
    async inspectRead(token) {
      const ticket = grant;
      if (!ticket?.id || ticket.token !== token || ticket.busy || Date.now() >= ticket.until)
        throw Error("记事本读取授权已结束");
      ticket.busy = true;
      try {
        const { space, id, channel, reply, base, digest } = ticket;
        const doc = await readDoc(space, id, { channel, reply });
        if (grant !== ticket || Date.now() >= ticket.until) throw Error("已停止读取");
        const c = context(space, id), record = load(c);
        if (!record || record.baseRevision !== base || (doc.revision || 1) !== base ||
            record.baseHash !== digest || hash(doc.body) !== digest) throw Error("原稿有变化，请重新核对");
        const draft = read(c, record);
        const chars = text => Array.from(text.replace(/\s/gu, "")).length;
        return { at: new Date().toISOString(), base, original: chars(doc.body), saved: chars(draft),
          changed: draft !== doc.body };
      } finally {
        if (grant === ticket) grant = undefined;
      }
    },
    async preview(space, id, rebase = false) {
      const c = context(space, id),
        r = load(c);
      if (!r) throw Error("请先用记事本打开这份资料");
      const d = await readDoc(space, id),
        body = read(c, r),
        revision = d.revision || 1;
      const conflict = r.baseRevision !== revision,
        changed = d.body !== body;
      const token = randomUUID();
      previews.delete(c.key);
      if (changed && (!conflict || rebase))
        previews.set(c.key, {
          token,
          revision,
          draft: r.draft,
          digest: hash(body),
          title: d.title,
        });
      return {
        token: previews.get(c.key)?.token,
        revision,
        base: r.baseRevision,
        conflict,
        changed,
        patch: textPatch(d.body, body),
        body,
      };
    },
    async confirm(space, id, token) {
      const c = context(space, id),
        r = load(c),
        preview = previews.get(c.key);
      if (
        !r ||
        !preview ||
        preview.token !== token ||
        preview.draft !== r.draft
      )
        throw Error("请先重新预览此草稿");
      const body = read(c, r);
      if (hash(body) !== preview.digest)
        throw Error("记事本已再次保存，请重新预览");
      previews.delete(c.key);
      await saveDoc(space, id, {
        title: preview.title,
        body,
        expectedRevision: preview.revision,
      });
      r.baseRevision = preview.revision + 1;
      r.baseHash = preview.digest;
      persist(c, r);
      return r.baseRevision;
    },
  };
}
