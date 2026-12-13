import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brandWindows } from "./brand-windows.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
if (process.platform !== "win32" || process.arch !== "x64")
  throw new Error("该打包脚本用于 Windows x64。");
const root = dirname(fileURLToPath(import.meta.url));
const { name, version, type, main, productName } = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
);
const dest = join(root, "release", `Daily-${version}-win-x64`);
const appDir = join(dest, "resources", "app");
const binary = require("electron");
if (!existsSync(binary)) throw new Error("需要先安装 Electron 桌面依赖");
mkdirSync(appDir, { recursive: true });
cpSync(dirname(binary), dest, { recursive: true });
renameSync(join(dest, "electron.exe"), join(dest, "Daily.exe"));
const files = [
  "desktop.cjs",
  "desktop-ipc.cjs",
  "web-pane.cjs",
  "running-preview-desktop.cjs",
  "running-preview.mjs",
  "web-read-task.cjs",
  "source-records.mjs",
  "local-defaults.cjs",
  "review-preload.cjs",
  "island-preload.cjs",
  "turn-island-state.mjs",
  "win-review.mjs",
  "codex-session.mjs",
  "kimi.mjs",
  "privacy.mjs",
  "usage.mjs",
  "task-trace.mjs",
  "bridges.mjs",
  "space-network.mjs",
  "site-listener.mjs",
  "checkout.mjs",
  "mcp-worker.mjs",
  "mcp-http.mjs",
  "toolbox.mjs",
  "host.mjs",
  "writing.mjs",
  "annotations.mjs",
  "html-annotation.mjs",
  "license.mjs",
  "license-public-key.pem",
  "cli.mjs",
  "model.mjs",
  "model-selection.mjs",
  "chat-dispatch.mjs",
  "chat-markdown.mjs",
  "turn-outcome.mjs",
  "team-runs.mjs",
  "engines.mjs",
  "scanner.mjs",
  "engine-events.mjs",
  "provider-env.mjs",
  "model-providers.mjs",
  "provider-vault.cjs",
  "provider-desktop.cjs",
  "provider-vault.ps1",
  "worktrees.mjs",
  "file-desk.mjs",
  "pairing.mjs",
  "deliveries.mjs",
  "access.mjs",
  "schedules.mjs",
  "media.mjs",
  "library.mjs",
  "review.mjs",
  "planning.mjs",
  "delegation.mjs",
  "review-write.mjs",
  "review-delivery.mjs",
  "response-time.mjs",
  "diagnostic-provider.mjs",
  "fde-loops.mjs",
  "fde-inputs.mjs",
  "local-asr.mjs",
  "local-asr.py",
  "fde-xlsx.py",
  "upload-preview.mjs",
  "office-text.py",
  "enterprise-graph.mjs",
  "polls.mjs",
  "publications.mjs",
  "client-receipts.mjs",
  "public",
  "README.md",
];
// Keep relative imports identical in source and in the portable host.
const connectorSources = join("packages", "connectors", "src");
mkdirSync(join(dest, connectorSources), { recursive: true });
for (const f of ["http-session.mjs", "registered-tool.ts", "mcp.ts", "contracts.ts"])
  cpSync(join(root, "../..", connectorSources, f), join(dest, connectorSources, f));
for (const f of files)
  cpSync(join(root, f), join(appDir, f), { recursive: true });
// HTML review resolves selected text against the original markup in the host.
// Copy only the parser and its runtime dependency (including their licenses).
for (const name of ["parse5", "entities"]) {
  let folder = dirname(require.resolve(name));
  while (dirname(folder) !== folder) {
    const manifest = join(folder, "package.json");
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8")).name === name) break;
    folder = dirname(folder);
  }
  if (dirname(folder) === folder) throw new Error("Missing package " + name);
  const output = join(appDir, "node_modules", name);
  mkdirSync(output, { recursive: true });
  for (const file of ["package.json", "LICENSE", "dist"])
    cpSync(join(folder, file), join(output, file), { recursive: true });
}
writeFileSync(
  join(appDir, "package.json"),
  JSON.stringify({ name, version, type, main, productName }, null, 2),
);
writeFileSync(
  join(dest, "daily-cli.cmd"),
  '@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"%~dp0Daily.exe" "%~dp0resources\\app\\cli.mjs" %*\r\nexit /b %ERRORLEVEL%\r\n',
);
brandWindows(join(dest, "Daily.exe"), appDir, version, productName);
console.log(join(dest, "Daily.exe"));
writeFileSync(
  join(dest, "Daily-Parallel.cmd"),
  [
    "@echo off",
    "setlocal",
    'set "DAILY_WORKBENCH_PORT=43823"',
    'set "DAILY_WORKBENCH_DATA=%USERPROFILE%\\.daily-workbench-parallel"',
    'start "" "%~dp0Daily.exe"',
    "",
  ].join("\r\n"),
);
