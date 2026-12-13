const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { matchesDesktopSender } = require("./desktop-ipc.cjs");
const { providerBridgeKey, vault } = require("./provider-vault.cjs");
const defaults = require("./local-defaults.cjs");

function registerProviderSettings(ipc, win, origin) {
  if (process.platform !== "win32") return;
  const channel = "daily:provider-settings";
  const lifetime = new AbortController();
  let entering = false;
  async function request(body) {
    const key = readFileSync(join(defaults.data, defaults.islandDropKeyFile), "utf8");
    const response = await fetch(origin + "/api/provider-settings", {
      method: "POST", redirect: "error", signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(35000)]),
      headers: { "content-type": "application/json", "x-daily-provider": providerBridgeKey(Buffer.from(key, "hex")) },
      body: JSON.stringify(body),
    });
    const value = await response.json();
    if (response.status === 404 && value.error === "未知地址")
      return { error: "当前宿主版本没有供应商设置。请结束旧宿主，再启动此版本。" };
    if (!response.ok) return { error: value.error };
    return { value: value.value };
  }
  ipc.handle(channel, async (event, action, details) => {
    if (!matchesDesktopSender(event, win.webContents, origin + "/")) return { error: "请在 Daily 主窗口管理模型供应商" };
    const { space, id, name, endpoint, protocol, access, enabled, modelId, displayName } = details || {};
    try {
      if (action !== "credential") {
        if (!["list", "save", "enable", "remove", "model", "connect", "enumerate", "probe"].includes(action))
          return { error: "未知供应商操作" };
        return await request({ action, space, id, name, endpoint, protocol, access, enabled, modelId, displayName });
      }
      if (entering) return { error: "请先完成已打开的 Windows 凭据窗口" };
      entering = true;
      try {
        const result = await request({ action: "credential-info", space, id });
        if (result.error) return result;
        const { generation, endpoint, name } = result.value;
        const cipher = await vault("Prompt", "输入「" + name + "」的 API 密钥\r\n" + endpoint, lifetime.signal);
        if (!cipher) return { value: false };
        return await request({ action: "credential-store", space, id, generation, cipher });
      } finally { entering = false; }
    } catch { return { error: "宿主或 Windows 凭据窗口不可用，请重新打开设置" }; }
  });
  win.once("closed", () => {
    lifetime.abort();
    ipc.removeHandler(channel);
  });
}
module.exports = { registerProviderSettings };
