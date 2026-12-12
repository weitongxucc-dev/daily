const { spawn } = require("node:child_process");
const { join } = require("node:path");
const { createHmac } = require("node:crypto");

function providerBridgeKey(islandKey) {
  return createHmac("sha256", islandKey).update("daily:provider-settings").digest("hex");
}

function vault(action, input, signal) {
  if (process.platform !== "win32") return Promise.reject(Error("此设备无法使用 Windows 凭据保护"));
  return new Promise((resolve, reject) => {
    const exe = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const child = spawn(exe, [
      "-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-File", join(__dirname, "provider-vault.ps1"), action,
    ], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], signal });
    const chunks = [];
    let size = 0;
    child.stdout.on("data", data => {
      size += data.length;
      if (size > 8192) child.kill();
      else chunks.push(data);
    });
    child.stdin.on("error", () => {});
    child.on("error", () => reject(Error("Windows 凭据保护无法启动")));
    child.on("close", code => code === 0 && size <= 8192
      ? resolve(Buffer.concat(chunks).toString("utf8"))
      : reject(Error("Windows 凭据保护无法读取或保存")));
    child.stdin.end(input);
  });
}

module.exports = { vault, providerBridgeKey };
