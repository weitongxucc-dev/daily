// Observe the real publication of a receipt, and optionally stop at that exact edge.
const fs = require("node:fs");
const path = require("node:path");
const { syncBuiltinESMExports } = require("node:module");

const link = fs.linkSync;
const folder = process.env.DAILY_WORKBENCH_DATA;
const calls = path.join(folder, "approved-review-write-calls.jsonl");
fs.linkSync = (source, destination) => {
  if (path.dirname(destination) !== path.join(folder, "approved-review-writes")) return link(source, destination);
  fs.appendFileSync(calls, JSON.stringify(path.basename(destination, ".json")) + "\n", { flush: true });
  link(source, destination);
  if (process.env.DAILY_TEST_STOP_AFTER_REVIEW_WRITE === "1") process.exit(86);
};
syncBuiltinESMExports();
