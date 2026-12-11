import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import test from "node:test";

test("执行所选 CLI 仅传其认证、模型及公共代理配置，隔离宿主和其他服务的合成凭据", t => {
  const folder = mkdtempSync(join(tmpdir(), "daily-provider-env-"));
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
  // Only OS launch values come from the machine. Every credential in this host is synthetic.
  const env = Object.fromEntries(["SystemRoot", "WINDIR", "ComSpec", "PATHEXT", "TMP", "TEMP"]
    .filter(key => process.env[key]).map(key => [key, process.env[key]]));
  Object.assign(env, { HOME: folder, USERPROFILE: folder, PATH: folder + delimiter + dirname(process.execPath) });
  const selected = {
    claude: ["ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CONFIG_DIR", "ANTHROPIC_MODEL", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"],
    codex: ["CODEX_HOME", "OPENAI_BASE_URL", "OPENAI_API_KEY"],
    kimi: ["KIMI_SHARE_DIR", "KIMI_API_KEY", "MOONSHOT_BASE_URL"],
  };
  const common = ["HTTPS_PROXY", "NO_PROXY", "SSL_CERT_FILE"];
  const other = ["GITHUB_TOKEN", "DAILY_WORKBENCH_STRIPE_SECRET", "SYNTHETIC_PRIVATE_TOKEN", "ANTHROPIC_UNRELATED_SECRET"];
  const markers = [...Object.values(selected).flat(), ...common, ...other];
  for (const key of markers) env[key] = "synthetic-" + key;
  const entries = {
    claude: "@anthropic-ai/claude-code/cli.js", codex: "@openai/codex/bin/codex.js", kimi: "@moonshot-ai/kimi-code/dist/main.mjs",
  };
  const module = new URL("../engines.mjs", import.meta.url).href;
  for (const [engine, entry] of Object.entries(entries)) {
    const receipt = join(folder, engine + ".json");
    const cli = process.platform === "win32" ? join(folder, "node_modules", entry) : join(folder, engine);
    mkdirSync(dirname(cli), { recursive: true });
    writeFileSync(cli, '#!/usr/bin/env node\nimport("node:fs").then(fs => {\n' +
      '  const seen = ' + JSON.stringify(markers) + '.filter(key => process.env[key] === "synthetic-" + key);\n' +
      '  fs.writeFileSync(' + JSON.stringify(receipt) + ', JSON.stringify(seen.sort()));\n' +
      '  process.exit(1);\n});\n');
    chmodSync(cli, 0o755);
    const script = 'import { execute } from ' + JSON.stringify(module) + ';\n' +
      'const task = { engine: ' + JSON.stringify(engine) + ', role:"核对", prompt:"核对", notes:[], inputs:[] };\n' +
      'try { await execute(task, "", process.cwd(), AbortSignal.timeout(10000)); } catch {}';
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: folder, env, stdio: "ignore", timeout: 15000, windowsHide: true,
    });
    assert.equal(child.status, 0, engine + " 宿主已退出");
    assert.deepEqual(JSON.parse(readFileSync(receipt, "utf8")), [...selected[engine], ...common].sort(), engine);
  }
});
