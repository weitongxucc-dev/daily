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
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
if (process.platform !== "win32" || process.arch !== "x64")
  throw new Error("该打包脚本用于 Windows x64。");
const root = dirname(fileURLToPath(import.meta.url));
const { name, version, type, main } = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
);
const dest = join(root, "release", `MiraDesk-${version}-win-x64`);
const appDir = join(dest, "resources", "app");
const binary = require("electron");
if (!existsSync(binary)) throw new Error("需要先安装 Electron 桌面依赖");
mkdirSync(appDir, { recursive: true });
cpSync(dirname(binary), dest, { recursive: true });
renameSync(join(dest, "electron.exe"), join(dest, "MiraDesk.exe"));
const files = [
  "desktop.cjs",
  "local-defaults.cjs",
  "review-preload.cjs",
  "win-review.mjs",
  "codex-session.mjs",
  "kimi.mjs",
  "privacy.mjs",
  "usage.mjs",
  "bridges.mjs",
  "site-listener.mjs",
  "checkout.mjs",
  "mcp-worker.mjs",
  "mcp-http.mjs",
  "toolbox.mjs",
  "host.mjs",
  "cli.mjs",
  "model.mjs",
  "engines.mjs",
  "engine-events.mjs",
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
  "polls.mjs",
  "publications.mjs",
  "public",
  "README.md",
  "PARITY.md",
];
for (const f of files)
  cpSync(join(root, f), join(appDir, f), { recursive: true });
writeFileSync(
  join(appDir, "package.json"),
  JSON.stringify(
    { name, version, type, main, productName: "MiraDesk" },
    null,
    2,
  ),
);
writeFileSync(
  join(dest, "miradesk-cli.cmd"),
  '@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"%~dp0MiraDesk.exe" "%~dp0resources\\app\\cli.mjs" %*\r\nexit /b %ERRORLEVEL%\r\n',
);
console.log(join(dest, "MiraDesk.exe"));
writeFileSync(
  join(dest, "MiraDesk-Parallel.cmd"),
  [
    "@echo off",
    "setlocal",
    'set "MIRADESK_PORT=43823"',
    'set "MIRADESK_DATA=%USERPROFILE%\\.miradesk-local-02"',
    'start "" "%~dp0MiraDesk.exe"',
    "",
  ].join("\r\n"),
);
