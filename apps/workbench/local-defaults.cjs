const { homedir } = require("node:os");
const { join } = require("node:path");

function readEnv(name, env = process.env) {
  return env["DAILY_WORKBENCH_" + name] ?? env["MIRADESK_" + name];
}

module.exports = {
  appId: "daily-workbench",
  hostVersion: 4,
  islandDropKeyFile: ".island-drop-key",
  port: Number(readEnv("PORT") || 43821),
  data: readEnv("DATA") || join(homedir(), ".daily-workbench"),
  readEnv,
};
