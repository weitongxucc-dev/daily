const { existsSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");
// Continue using the parallel workspace created by the 0.2 Windows release.
const previousParallel = join(homedir(), ".miradesk-local-02");
const parallel = existsSync(previousParallel);
module.exports = {
  port: Number(process.env.MIRADESK_PORT || (parallel ? 43823 : 43821)),
  data:
    process.env.MIRADESK_DATA ||
    (parallel ? previousParallel : join(homedir(), ".miradesk-local")),
};
