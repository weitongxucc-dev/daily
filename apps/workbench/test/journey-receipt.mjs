import { appendFileSync } from "node:fs";
import { join } from "node:path";

// Receipts deliberately contain only the step and explicitly selected fixture metadata.
export function checkpoint(step, ids = {}) {
  const dir = process.env.DAILY_JOURNEY_REPORT;
  if (dir) appendFileSync(join(dir, "steps.jsonl"), JSON.stringify({ time: new Date().toISOString(), step, ...ids }) + "\n");
}

export async function captureFailure(page, stage) {
  checkpoint(stage, { failed: true });
  const dir = process.env.DAILY_JOURNEY_REPORT;
  if (dir && page && !page.isClosed())
    await page.screenshot({ path: join(dir, "failure.png"), timeout: 3000 }).catch(() => {});
}
