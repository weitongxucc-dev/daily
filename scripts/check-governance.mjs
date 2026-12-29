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
    path.join(ROOT, "THIRD_PARTY_NOTICES.md"),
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

function checkDocConsistency() {
  const totalFiles = [
    "docs/product/prd.md",
    "docs/README.md",
    "docs/architecture.md",
    "docs/product/specs/README.md",
    "docs/data-and-api.md",
  ];
  for (const rel of totalFiles) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) {
      errors.push(`跨文档一致性检查缺失文件: ${rel}`);
      continue;
    }
    const content = fs.readFileSync(full, "utf8");
    if (/65\s*(项|个功能点)/.test(content)) {
      errors.push(`过期功能总数拦截: ${rel} 仍残留 "65 项/个功能点"`);
    }
    if (!/\b67\b/.test(content)) {
      errors.push(`功能总数缺失: ${rel} 未包含现行总数 "67"`);
    }
  }

  for (const rel of ["docs/product/prd.md", "docs/product/specs/README.md"]) {
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, "utf8");
    for (const id of ["B6", "C5"]) {
      if (!new RegExp(`\\b${id}\\b`).test(content)) {
        errors.push(`功能编号缺失: ${rel} 缺少 "${id}"`);
      }
    }
  }

  const akPath = path.join(ROOT, "docs/product/specs/A-K1-K2-bots-memory-plugins.md");
  if (fs.existsSync(akPath)) {
    const akLines = fs.readFileSync(akPath, "utf8").split(/\r?\n/);
    const a4Row = akLines.find((line) => /^\|\s*\*\*A4\*\*/.test(line)) || "";
    const a5Row = akLines.find((line) => /^\|\s*\*\*A5\*\*/.test(line)) || "";
    if (!a4Row || !/(入组|编配|授权)/.test(a4Row)) {
      errors.push(`编号漂移拦截: A-K1-K2-bots-memory-plugins.md 中 **A4** 未对应入组/编配授权`);
    }
    if (!a5Row || !/记忆/.test(a5Row)) {
      errors.push(`编号漂移拦截: A-K1-K2-bots-memory-plugins.md 中 **A5** 未对应记忆管理`);
    }
  }
}

checkLineLimit("AGENTS.md", 120);
checkLineLimit("docs/README.md", 80);
checkLineLimit("docs/architecture.md", 100);
checkMarkdownLinks();
checkDocConsistency();
checkTrackedEnv();
checkUiJargon();

if (errors.length > 0) {
  console.error("Governance check FAILED:");
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
} else {
  console.log(
    "Governance check PASSED (AGENTS.md <= 120, docs/README.md <= 80, docs/architecture.md <= 100, links, consistency & safety OK)."
  );
}
