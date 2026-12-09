import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  existsSync,
  lstatSync,
  realpathSync,
  readFileSync,
} from "node:fs";
import { join, relative, isAbsolute, sep } from "node:path";
import { tmpdir } from "node:os";

const previewLimit = 250_000;
const listLimit = 250;
// Git for Windows uses its POSIX spelling for the null file in both config and diff.
const devNull = "/dev/null";

function runGit(cwd, args, maxBuffer = 2_000_000) {
  return spawnSync(
    "git",
    [
      "--literal-pathspecs",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=" + devNull,
      ...args,
    ],
    {
      cwd,
      maxBuffer,
      encoding: "utf8",
      windowsHide: true,
      timeout: 8000,
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: devNull,
        GIT_OPTIONAL_LOCKS: "0",
      },
    },
  );
}

function filesPage(files, query) {
  const needle = query.toLocaleLowerCase();
  const matches = files.filter((f) =>
    f.path.toLocaleLowerCase().includes(needle),
  );
  return { files: matches.slice(0, listLimit), total: matches.length };
}

function readPatch(proc, noIndex = false) {
  if (proc.error?.code === "ENOBUFS")
    return { notice: "差异超过预览大小限制。" };
  if (proc.error || (proc.status !== 0 && !(noIndex && proc.status === 1)))
    throw new Error("Git 差异读取失败，请刷新工作台后重试。");
  return parsePatch(proc.stdout);
}

export function parsePatch(patch) {
  const rows = [];
  let oldLine,
    newLine,
    added = 0,
    removed = 0,
    truncated = false;
  for (const line of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      if (rows.length < 4000) rows.push({ kind: "hunk", text: line });
      else truncated = true;
      continue;
    }
    if (oldLine === undefined || !line) continue;
    let oldNo = null,
      newNo = null,
      kind;
    switch (line[0]) {
      case "+":
        kind = "add";
        newNo = newLine++;
        added++;
        break;
      case "-":
        kind = "remove";
        oldNo = oldLine++;
        removed++;
        break;
      case " ":
        kind = "context";
        oldNo = oldLine++;
        newNo = newLine++;
        break;
      case "\\":
        kind = "marker";
        break;
      default:
        continue;
    }
    if (rows.length < 4000)
      rows.push({ kind, oldNo, newNo, text: line.slice(1) });
    else truncated = true;
  }
  const notice = rows.length
    ? null
    : /Binary files |GIT binary patch/.test(patch)
      ? "二进制文件，仅显示状态。"
      : patch.trim()
        ? "文件属性或空文件发生变化。"
        : "文本内容相同。";
  return { rows, added, removed, truncated, notice };
}

export function textPatch(before, after) {
  if (
    Buffer.byteLength(before || "") > previewLimit ||
    Buffer.byteLength(after || "") > previewLimit
  )
    return { notice: "文件超过 250 KB，无法逐行预览。" };
  if (before?.includes("\0") || after?.includes("\0"))
    return { notice: "二进制文件，仅显示状态。" };
  const tmp = mkdtempSync(join(tmpdir(), "miradesk-review-"));
  try {
    for (const [name, text] of [
      ["before", before],
      ["after", after],
    ]) {
      if (text !== null)
        writeFileSync(join(tmp, name), text, { mode: 0o600, flag: "wx" });
    }
    return readPatch(
      runGit(tmp, [
        "diff",
        "--no-index",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--",
        before === null ? devNull : "before",
        after === null ? devNull : "after",
      ]),
      true,
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function docFiles(doc) {
  const map = new Map();
  if (!doc) return map;
  map.set("body", { path: "交付说明", text: doc.body });
  for (const file of doc.files || []) map.set("file:" + file.path, file);
  return map;
}

export function deliveryChanges(space, task, params) {
  const targetId = params.get("doc") || task.versions.at(-1);
  if (!targetId) return filesPage([], "");
  const idx = task.versions.indexOf(targetId);
  if (idx < 0) throw new Error("交付版本不属于当前任务");
  const baseId = params.has("base")
    ? params.get("base")
    : task.versions[idx - 1];
  if (baseId && !task.versions.slice(0, idx).includes(baseId))
    throw new Error("基准必须是同一任务更早的版本");
  const docs = new Map(space.docs.map((d) => [d.id, d]));
  if (!docs.has(targetId) || (baseId && !docs.has(baseId)))
    throw new Error("交付记录已缺失");
  const before = docFiles(docs.get(baseId)),
    after = docFiles(docs.get(targetId));
  const changed = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(key),
      b = after.get(key);
    if (a?.text === b?.text) continue;
    changed.push({
      key,
      path: (b || a).path,
      status: a ? (b ? "M" : "D") : "A",
    });
  }
  if (!params.has("file")) return filesPage(changed, params.get("q") || "");
  const file = changed.find((f) => f.key === params.get("file"));
  if (!file) throw new Error("请从变更清单选择文件");
  return {
    file,
    sections: [
      {
        title: "交付差异",
        ...textPatch(
          before.get(file.key)?.text ?? null,
          after.get(file.key)?.text ?? null,
        ),
      },
    ],
  };
}

export function workspaceChanges(cwd, params) {
  if (!existsSync(join(cwd, ".git"))) return filesPage([], "");
  const stat = runGit(
    cwd,
    ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"],
    16_000_000,
  );
  if (stat.error || stat.status !== 0) throw new Error("工作区状态读取失败");
  const files = stat.stdout
    .split("\0")
    .filter(Boolean)
    .map((line) => ({
      status: line.slice(0, 2),
      path: line.slice(3),
      key: line.slice(3),
    }));
  if (!params.has("file")) return filesPage(files, params.get("q") || "");
  const file = files.find((f) => f.key === params.get("file"));
  if (!file) throw new Error("文件状态已改变，请刷新清单");
  const sections = [];
  if (file.status === "??") {
    const path = join(cwd, file.path);
    const rel = relative(realpathSync(cwd), realpathSync(path));
    const stat = lstatSync(path);
    if (
      !rel ||
      isAbsolute(rel) ||
      rel === ".." ||
      rel.startsWith(".." + sep) ||
      !stat.isFile()
    )
      return {
        file,
        sections: [
          { title: "未跟踪", notice: "链接或特殊文件不提供内容预览。" },
        ],
      };
    const diff =
      stat.size > previewLimit
        ? { notice: "文件超过 250 KB，无法逐行预览。" }
        : textPatch(null, readFileSync(path, "utf8"));
    sections.push({ title: "未跟踪", ...diff });
  } else {
    for (const [column, label, extra] of [
      [0, "已暂存", ["--cached"]],
      [1, "未暂存", []],
    ]) {
      if (file.status[column] === " ") continue;
      const diff = readPatch(
        runGit(cwd, [
          "diff",
          ...extra,
          "--no-textconv",
          "--no-ext-diff",
          "--no-color",
          "--no-renames",
          "--",
          file.path,
        ]),
      );
      sections.push({ title: label, ...diff });
    }
  }
  return { file, sections };
}
