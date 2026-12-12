#!/bin/bash
# Launch the isolated #20 acceptance workspace when opened from Finder.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
macos_version=$(sw_vers -productVersion)
if (( ${macos_version%%.*} < 13 )); then
  echo "当前系统是 macOS $macos_version。Daily 使用的 Electron 45.3.2 需要 macOS 13 Ventura 或更高版本。"
  exit 1
fi
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo '请先安装 Node.js 22.15 或更高版本以及 npm，再从 Finder 打开此文件。'
  exit 1
fi
node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || major === 22 && minor < 15) { console.error("需要 Node.js 22.15 或更高版本"); process.exit(1); }'
npm --prefix apps/workbench ci --workspaces=false
export DAILY_MAC_SMOKE_ARTIFACTS="$PWD/issue20-artifacts"
npm --prefix apps/workbench run verify:mac -- --manual
