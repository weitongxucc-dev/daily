import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  lstatSync,
} from "node:fs";
import { join, isAbsolute, basename } from "node:path";
import { randomUUID } from "node:crypto";

function git(dir, args) {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=MiraDesk",
      "-c",
      "user.email=local@miradesk.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "-C",
      dir,
      ...args,
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30000,
    },
  ).trim();
}
export function checkout(data, sid, task) {
  const hub = join(data, "repositories", task.repository?.id || sid),
    cwd = join(data, "sessions", task.id);
  if (!existsSync(join(hub, ".git"))) {
    mkdirSync(hub, { recursive: true });
    git(hub, ["init", "--initial-branch=main"]);
    git(hub, ["commit", "--allow-empty", "-m", "Initial workspace"]);
  }
  if (!existsSync(join(cwd, ".git"))) {
    mkdirSync(join(data, "sessions"), { recursive: true });
    git(hub, [
      "worktree",
      "add",
      "--detach",
      cwd,
      task.baseCommit || task.repository?.head || "main",
    ]);
  }
  return cwd;
}
export function importRepository(data, source) {
  if (
    typeof source !== "string" ||
    !isAbsolute(source) ||
    !existsSync(join(source, ".git"))
  )
    throw new Error("请选择已有提交的本地 Git 工作目录");
  const head = git(source, ["rev-parse", "--verify", "HEAD^{commit}"]);
  const id = randomUUID(),
    hub = join(data, "repositories", id);
  mkdirSync(hub, { recursive: true });
  git(hub, ["init", "--initial-branch=main"]);
  git(hub, [
    "-c",
    "protocol.allow=never",
    "-c",
    "protocol.file.allow=always",
    "fetch",
    "--no-tags",
    "--no-recurse-submodules",
    "--",
    source,
    head,
  ]);
  git(hub, ["update-ref", "refs/heads/main", head]);
  return { id, head, name: basename(source) };
}
export function checkpoint(cwd, taskId, version, body, files = []) {
  const filename = taskId + "-v" + version + ".md",
    path = join(cwd, filename);
  // Keep any local edits intact. A repeated save of identical content is safe.
  if (existsSync(path)) {
    if (!lstatSync(path).isFile() || readFileSync(path, "utf8") !== body)
      throw new Error("交付文件存在本地更改，请先移走 " + filename);
  } else writeFileSync(path, body, { flag: "wx" });
  const targets = [filename],
    prefix = taskId + "-v" + version;
  for (const item of files) {
    const dirs = [prefix, ...item.path.split("/").slice(0, -1)];
    let current = cwd;
    for (const dir of dirs) {
      current = join(current, dir);
      if (existsSync(current)) {
        if (!lstatSync(current).isDirectory())
          throw new Error("交付目录存在冲突");
      } else mkdirSync(current);
    }
    const rel = prefix + "/" + item.path,
      full = join(cwd, rel);
    if (existsSync(full)) {
      if (!lstatSync(full).isFile() || readFileSync(full, "utf8") !== item.text)
        throw new Error("交付文件存在本地更改");
    } else writeFileSync(full, item.text, { flag: "wx" });
    targets.push(rel);
  }
  git(cwd, ["add", "--", ...targets]);
  git(cwd, [
    "commit",
    "--allow-empty",
    "-m",
    "Delivery version " + version,
    "--",
    ...targets,
  ]);
  return git(cwd, ["rev-parse", "HEAD"]);
}

function treeEntries(cwd, ref) {
  const tree = execFileSync(
    "git",
    ["-C", cwd, "ls-tree", "-r", "-l", "-z", ref],
    { encoding: "utf8", windowsHide: true, maxBuffer: 16000000 },
  );
  return tree.split("\0").flatMap((row) => {
    const m = /^(100[0-7]{3}) blob ([a-f0-9]+)\s+(\d+)\t([\s\S]+)$/.exec(row);
    return m ? [{ oid: m[2], size: Number(m[3]), path: m[4] }] : [];
  });
}
function textBlob(cwd, entry, strict = false) {
  if (!entry || entry.size > 250000)
    throw new Error("仅可预览当前提交中不超过 250 KB 的文本");
  const content = execFileSync(
    "git",
    ["-C", cwd, "cat-file", "blob", entry.oid],
    { windowsHide: true, maxBuffer: 260000 },
  );
  if (content.includes(0)) throw new Error("二进制文件不提供文本预览");
  if (!strict) return content.toString("utf8");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch {
    throw new Error("此文件无法按 UTF-8 文本读取");
  }
}
export function inspectTree(cwd, blob, query = "", directory) {
  if (!existsSync(join(cwd, ".git"))) return { files: [], total: 0 };
  const entries = treeEntries(cwd, "HEAD");
  if (!blob) {
    if (directory !== undefined && !query) {
      const prefix = directory ? directory + "/" : "";
      const children = new Map();
      for (const entry of entries) {
        if (!entry.path.startsWith(prefix)) continue;
        const suffix = entry.path.slice(prefix.length),
          slash = suffix.indexOf("/");
        if (slash < 0) children.set(entry.path, entry);
        else {
          const path = prefix + suffix.slice(0, slash);
          if (!children.has(path))
            children.set(path, { path, directory: true });
        }
      }
      const files = [...children.values()].sort(
        (a, b) =>
          Number(!!b.directory) - Number(!!a.directory) ||
          a.path.localeCompare(b.path),
      );
      return { files: files.slice(0, 250), total: files.length };
    }
    const matches = entries.filter((e) =>
      e.path.toLowerCase().includes(query.toLowerCase()),
    );
    return { files: matches.slice(0, 250), total: matches.length };
  }
  const entry = entries.find((e) => e.oid === blob);
  return { body: textBlob(cwd, entry), path: entry.path };
}

// Freeze the task's reachable regular blobs before the model starts. Never
// accept a filesystem path or a Git ref from an engine tool call.
export function repositoryReader(cwd) {
  const commit = git(cwd, ["rev-parse", "--verify", "HEAD^{commit}"]);
  const entries = treeEntries(cwd, commit);
  const page = { type: "integer", minimum: 0 };
  const spec = (name, description, properties, required) => ({
    type: "function",
    name,
    description,
    inputSchema: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
  });
  const tools = [
    spec(
      "miradesk_repo_list",
      "List regular files from the task's pinned Git commit. Filter by path substring, repeat with nextOffset for more.",
      { query: { type: "string" }, offset: page },
      [],
    ),
    spec(
      "miradesk_repo_read",
      "Read UTF-8 text from a blob listed for this task. Repeat with the returned nextOffset to continue.",
      { oid: { type: "string" }, offset: page },
      ["oid"],
    ),
  ];
  function call(name, p = {}) {
    const offset = p.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0)
      throw new Error("分页位置无效");
    if (name === "miradesk_repo_list") {
      const query = p.query ?? "";
      if (typeof query !== "string" || query.length > 250)
        throw new Error("查询无效");
      const matches = entries.filter((e) =>
        e.path.toLowerCase().includes(query.toLowerCase()),
      );
      return {
        commit,
        total: matches.length,
        files: matches.slice(offset, offset + 50),
        nextOffset: offset + 50 < matches.length ? offset + 50 : null,
      };
    }
    if (name === "miradesk_repo_read") {
      const entry = entries.find((e) => e.oid === p.oid);
      const body = textBlob(cwd, entry, true);
      return {
        commit,
        path: entry.path,
        text: body.slice(offset, offset + 16000),
        nextOffset: offset + 16000 < body.length ? offset + 16000 : null,
      };
    }
    throw new Error("该仓库操作不可用");
  }
  return { tools, call, commit };
}
