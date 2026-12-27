#!/usr/bin/env node
/**
 * 第一层代码硬门禁（零外部依赖）
 * 检查项：
 * 1. AGENTS.md ≤ 120 行，docs/README.md ≤ 80 行，docs/architecture.md ≤ 100 行
 * 2. 核心 Markdown 相对链接无死链（自动跳过 docs/archive/）
 * 3. Git 仓库中无已跟踪的真实 .env 文件
 * 4. 前端 UI 目录（若存在）工程黑话静态扫描
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = process.cwd();
const errors = [];

function checkLineLimit(relPath, maxLines) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) {
    errors.push(`缺失必需文件: ${relPath}`);
    return;
  }
  const lines = fs.readFileSync(full, "utf8").split(/\r?\n/).length;
  if (lines > maxLines) {
    errors.push(`${relPath} 超出行数上限: ${lines}/${maxLines} 行`);
  }
}

function walkFiles(dir, exts, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".git", "dist", "build", ".next", "archive"].includes(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, results);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function checkMarkdownLinks() {
  const mdFiles = [
    path.join(ROOT, "AGENTS.md"),
    path.join(ROOT, "DESIGN.md"),
    path.join(ROOT, "README.md"),
    path.join(ROOT, "prototype/README.md"),
    ...walkFiles(path.join(ROOT, "docs"), [".md"]),
    ...walkFiles(path.join(ROOT, ".agents"), [".md"]),
  ].filter((f) => fs.existsSync(f));

  const linkRe = /\[[^\]]+\]\(([^)]+)\)/g;
  for (const file of mdFiles) {
    const content = fs.readFileSync(file, "utf8");
    let match;
    while ((match = linkRe.exec(content)) !== null) {
      const target = match[1].trim().split("#")[0];
      if (!target || /^(https?:|mailto:|file:)/i.test(target)) continue;
      const resolved = path.resolve(path.dirname(file), target);
      if (!fs.existsSync(resolved)) {
        errors.push(`死链: ${path.relative(ROOT, file)} -> ${target}`);
      }
    }
  }
}

function checkTrackedEnv() {
  try {
    const out = execSync("git ls-files", { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] })
      .toString("utf8")
      .split(/\r?\n/)
      .filter(Boolean);
    for (const file of out) {
      const base = path.basename(file);
      if (/^\.env(\..+)?$/.test(base) && !/\.(example|sample|template)$/i.test(base)) {
        errors.push(`安全红线: 检测到已跟踪的敏感环境文件 ${file}`);
      }
    }
  } catch {
    // 非 git 仓库时跳过
  }
}

function checkUiJargon() {
  const uiRoots = ["apps/web/src", "apps/desktop/src", "src/components", "src/pages", "web/src"];
  const jargonRe = /\b(stderr|stdout|exit code|worktree|EPERM|traceback)\b/i;

  for (const relRoot of uiRoots) {
    const fullRoot = path.join(ROOT, relRoot);
    if (!fs.existsSync(fullRoot)) continue;
    const uiFiles = walkFiles(fullRoot, [".tsx", ".jsx", ".vue", ".svelte"]);
    for (const file of uiFiles) {
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/^\s*(\/\/|\*|import\s)/.test(line)) return;
        const m = line.match(jargonRe);
        if (m) {
          errors.push(
            `前端工程黑话拦截: ${path.relative(ROOT, file)}:${idx + 1} 命中 "${m[0]}"`
          );
        }
      });
    }
  }
}

checkLineLimit("AGENTS.md", 120);
checkLineLimit("docs/README.md", 80);
checkLineLimit("docs/architecture.md", 100);
checkMarkdownLinks();
checkTrackedEnv();
checkUiJargon();

if (errors.length > 0) {
  console.error("Governance check FAILED:");
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
} else {
  console.log(
    "Governance check PASSED (AGENTS.md <= 120, docs/README.md <= 80, docs/architecture.md <= 100, links & safety OK)."
  );
}
