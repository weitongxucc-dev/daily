import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { signInvite } from "../license.mjs";

function exactTime(value) {
  if (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value))
    throw Error("请使用带时区的 ISO 8601 时间");
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw Error("时间无效");
  return new Date(time).toISOString();
}

try {
  const { values } = parseArgs({
    options: {
      "private-key": { type: "string" },
      plan: { type: "string" },
      tier: { type: "string", default: "personal" },
      days: { type: "string" },
      "expires-at": { type: "string" },
      "not-after": { type: "string" },
    },
  });
  if (
    !values["private-key"] ||
    !values.plan ||
    (values.days === undefined) === (values["expires-at"] === undefined) ||
    (values.days !== undefined && !/^[1-9]\d*$/.test(values.days))
  )
    throw Error("用法：--private-key <PEM 路径> --plan <套餐> (--days <天数> | --expires-at <ISO 时间>) [--tier personal|team] [--not-after <ISO 时间>]");
  const payload = {
    codeId: randomUUID(),
    plan: values.plan,
    tier: values.tier,
    durationDays: Number(values.days ?? 0),
    issuedAt: new Date().toISOString(),
  };
  if (values["expires-at"]) payload.expiresAt = exactTime(values["expires-at"]);
  if (values["not-after"]) payload.notAfter = exactTime(values["not-after"]);
  const privateKey = readFileSync(values["private-key"]);
  process.stdout.write(signInvite(payload, privateKey) + "\n");
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
