import {
  createHmac,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign,
  timingSafeEqual,
  verify,
} from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DAY = 86_400_000;
const CLOCK_TOLERANCE = 120_000;
const MAX_CODE_LENGTH = 4096;
const issuerFile = new URL("./license-public-key.pem", import.meta.url);

function problem(code, message, httpStatus = 400) {
  return Object.assign(new Error(message), { code, httpStatus });
}

function invalidInvite() {
  return problem("invalid_invite", "邀请码无效，请核对后重试。");
}

function timestamp(value) {
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value)
    throw invalidInvite();
  return time;
}

function validatePayload(payload) {
  if (
    !payload ||
    typeof payload !== "object" ||
    typeof payload.codeId !== "string" ||
    !/^[a-zA-Z0-9_-]{8,100}$/.test(payload.codeId) ||
    typeof payload.plan !== "string" ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(payload.plan) ||
    !["personal", "team"].includes(payload.tier) ||
    !Number.isSafeInteger(payload.durationDays) ||
    payload.durationDays < 0 ||
    payload.durationDays > 36_500 ||
    (payload.durationDays === 0) !== (payload.expiresAt !== undefined)
  )
    throw invalidInvite();
  const issuedAt = timestamp(payload.issuedAt);
  if (payload.notAfter !== undefined && timestamp(payload.notAfter) <= issuedAt)
    throw invalidInvite();
  if (payload.expiresAt !== undefined && timestamp(payload.expiresAt) <= issuedAt)
    throw invalidInvite();
  return payload;
}

export function signInvite(payload, privateKey) {
  validatePayload(payload);
  const key = privateKey?.type === "private" ? privateKey : createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== "ed25519") throw Error("发码需要 Ed25519 私钥");
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = sign(null, Buffer.from(encoded), key).toString("base64url");
  const code = "DAILY-" + encoded + "." + signature;
  if (code.length > MAX_CODE_LENGTH) throw invalidInvite();
  return code;
}

export function verifyInvite(code, publicKey) {
  if (typeof code !== "string" || code.length > MAX_CODE_LENGTH)
    throw invalidInvite();
  const match = /^DAILY-([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{86})$/.exec(code.trim());
  if (!match) throw invalidInvite();
  const [, encoded, signature] = match;
  const body = Buffer.from(encoded, "base64url");
  const bytes = Buffer.from(signature, "base64url");
  try {
    const key = publicKey?.type === "public" ? publicKey : createPublicKey(publicKey);
    if (
      key.asymmetricKeyType !== "ed25519" ||
      body.toString("base64url") !== encoded ||
      bytes.toString("base64url") !== signature ||
      !verify(null, Buffer.from(encoded), key, bytes)
    )
      throw invalidInvite();
    return validatePayload(JSON.parse(body.toString("utf8")));
  } catch {
    throw invalidInvite();
  }
}

function applyInvite(prior, payload, redeemedAt) {
  if (Date.parse(payload.issuedAt) > redeemedAt + CLOCK_TOLERANCE)
    throw problem("invite_not_yet_valid", "邀请码尚未生效，请检查系统日期和时间。");
  if (payload.notAfter && Date.parse(payload.notAfter) <= redeemedAt)
    throw problem("invite_expired", "此邀请码已超过兑换期限。");
  const base = Math.max(redeemedAt, prior?.expiresAt ?? 0);
  const expiresAt = payload.expiresAt
    ? Date.parse(payload.expiresAt)
    : base + payload.durationDays * DAY;
  if (expiresAt <= base || !Number.isFinite(new Date(expiresAt).getTime()))
    throw problem("invite_no_extension", "此邀请码的到期时间无法延长当前授权。");
  return {
    activatedAt: prior?.activatedAt ?? redeemedAt,
    expiresAt,
    plan: payload.plan,
    tier: payload.tier,
  };
}

function readOptional(file) {
  try {
    return readFileSync(file);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    return null;
  }
}

function signatureFor(record, key) {
  return createHmac("sha256", key).update(JSON.stringify(record)).digest();
}

function restore(bytes, key, publicKey) {
  if (!bytes && !key) return null;
  if (!bytes || key?.length !== 32) throw Error("Incomplete license record");
  const { integrity, ...record } = JSON.parse(bytes.toString("utf8"));
  const stored = Buffer.from(integrity, "hex");
  if (
    stored.length !== 32 ||
    !timingSafeEqual(stored, signatureFor(record, key)) ||
    record.version !== 1 ||
    !Number.isSafeInteger(record.lastCheckedAt) ||
    !Array.isArray(record.redemptions) ||
    !record.redemptions.length
  )
    throw Error("Invalid license record");

  const redeemed = new Set();
  let entitlement = null;
  let previousTime = 0;
  for (const { code, redeemedAt } of record.redemptions) {
    const payload = verifyInvite(code, publicKey);
    if (
      redeemed.has(payload.codeId) ||
      !Number.isSafeInteger(redeemedAt) ||
      redeemedAt < previousTime ||
      redeemedAt > record.lastCheckedAt
    )
      throw Error("Invalid redemption");
    entitlement = applyInvite(entitlement, payload, redeemedAt);
    redeemed.add(payload.codeId);
    previousTime = redeemedAt;
  }
  if (
    Object.keys(entitlement).some((field) => entitlement[field] !== record[field]) ||
    JSON.stringify([...redeemed]) !== JSON.stringify(record.redeemedCodeIds)
  )
    throw Error("Inconsistent entitlement");
  return record;
}

const storageProblem = () =>
  problem("license_storage", "本机授权记录无法读取或保存，请检查数据目录。", 503);

export function createLicense({ folder, publicKey, clock = Date.now }) {
  const file = join(folder, "license.json");
  const keyFile = join(folder, ".license-integrity");
  let key, record, damaged;
  try {
    publicKey ??= readFileSync(issuerFile);
    key = readOptional(keyFile);
    record = restore(readOptional(file), key, publicKey);
  } catch {
    damaged = true;
  }
  let lastSeen = record?.lastCheckedAt ?? 0;

  function persist(next) {
    const temp = file + "." + randomBytes(8).toString("hex") + ".tmp";
    const integrity = signatureFor(next, key).toString("hex");
    try {
      writeFileSync(temp, JSON.stringify({ ...next, integrity }), {
        encoding: "utf8",
        mode: 0o600,
        flag: "wx",
        flush: true,
      });
      renameSync(temp, file);
    } catch {
      try { rmSync(temp, { force: true }); } catch {}
      throw storageProblem();
    }
    record = next;
  }

  function readClock() {
    const wall = clock();
    const rollback = wall < lastSeen - CLOCK_TOLERANCE;
    lastSeen = Math.max(wall, lastSeen);
    return { time: lastSeen, rollback };
  }

  function status() {
    const { time, rollback } = readClock();
    let reason = damaged ? "storage" : rollback ? "clock_rollback" : null;
    if (record && !reason) {
      const crossedExpiry = record.lastCheckedAt < record.expiresAt && time >= record.expiresAt;
      if (crossedExpiry || time - record.lastCheckedAt >= 60_000) {
        try {
          persist({ ...record, lastCheckedAt: time });
        } catch {
          reason = "storage";
        }
      }
    }
    const remainingDays = reason || !record
      ? 0
      : Math.max(0, Math.ceil((record.expiresAt - time) / DAY));
    const state = reason
      ? "expired"
      : !record
        ? "unactivated"
        : remainingDays === 0
          ? "expired"
          : remainingDays <= 3
            ? "expiring_soon"
            : "active";
    return {
      state,
      remainingDays,
      expiresAt: record ? new Date(record.expiresAt).toISOString() : null,
      plan: record?.plan ?? null,
      tier: record?.tier ?? null,
      canExecute: state === "active" || state === "expiring_soon",
      reason,
    };
  }

  function activate(code) {
    if (damaged) throw storageProblem();
    const payload = verifyInvite(code, publicKey);
    if (record?.redeemedCodeIds.includes(payload.codeId))
      throw problem("invite_redeemed", "此邀请码已在本机兑换过。", 409);
    const { time, rollback } = readClock();
    if (rollback)
      throw problem("license_clock", "系统时间早于上次校验，请校准后再兑换。", 403);
    const entitlement = applyInvite(record, payload, time);
    const newKey = !key;
    try {
      if (newKey) {
        const secret = randomBytes(32);
        writeFileSync(keyFile, secret, { mode: 0o600, flag: "wx", flush: true });
        key = secret;
      }
      persist({
        version: 1,
        ...entitlement,
        redeemedCodeIds: [...(record?.redeemedCodeIds ?? []), payload.codeId],
        lastCheckedAt: time,
        redemptions: [...(record?.redemptions ?? []), { code: code.trim(), redeemedAt: time }],
      });
    } catch {
      if (newKey && key) {
        try {
          rmSync(keyFile);
          key = null;
        } catch {
          damaged = true;
        }
      }
      throw storageProblem();
    }
    return status();
  }

  function requireExecution() {
    const current = status();
    if (current.canExecute) return;
    const message = current.reason === "clock_rollback"
      ? "检测到系统时间回拨，请校准时间以恢复助手执行。历史记录与资料仍可查看和导出。"
      : current.reason === "storage"
        ? "本机授权记录无法校验。历史记录与资料仍可查看和导出。"
        : current.state === "unactivated"
          ? "尚未激活 Daily。历史记录与资料仍可查看和导出，输入邀请码即可启用助手。"
          : "当前授权已到期。历史记录与资料仍可查看和导出，输入新邀请码即可恢复助手执行。";
    throw problem(current.state === "unactivated" ? "license_required" : "license_expired", message, 402);
  }

  return { status, activate, requireExecution };
}
