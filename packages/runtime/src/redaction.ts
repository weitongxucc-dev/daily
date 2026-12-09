import type { JsonValue } from "../../contracts/src/index.ts";

const redacted = "[REDACTED]";
const sensitiveKey = /token|secret|password|passwd|api[-_ ]?key|authorization|credential|private[-_ ]?key|cookie/i;

function isSensitiveKey(key: string): boolean {
  return key !== "maxTokens" && sensitiveKey.test(key);
}

export function hasRedactedCredential(value: JsonValue): boolean {
  return !!value && typeof value === "object" && Object.entries(value).some(
    ([key, child]) => (isSensitiveKey(key) && child === redacted) || hasRedactedCredential(child),
  );
}

export function toJsonValue(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as JsonValue;
}

export function credentialValues(value: JsonValue): Set<string> {
  const credentials = new Set<string>();
  function collect(value: JsonValue, sensitive = false): void {
    if (typeof value === "string" && sensitive && value && value !== redacted) credentials.add(value);
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) collect(child, sensitive || isSensitiveKey(key));
    }
  }
  collect(value);
  return credentials;
}

export function redactText(value: string, credentials: ReadonlySet<string> = new Set()): string {
  const scrubbed = [...credentials].sort((a, b) => b.length - a.length).reduce(
    (result, credential) => result.replaceAll(credential, () => redacted),
    value,
  );
  return scrubbed.replace(
    /\b([\w-]*(?:token|secret|password|passwd|api[-_]?key|authorization|credential|private[-_]?key|cookie)[\w-]*)\s*[:=]\s*(?:(?:Bearer|Basic)\s+)?(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
    "$1=[REDACTED]",
  );
}

export function redactJson(value: JsonValue, credentials = credentialValues(value)): JsonValue {
  if (typeof value === "string") return redactText(value, credentials);
  if (Array.isArray(value)) return value.map((child) => redactJson(child, credentials));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(
      ([key, child]) => [key, isSensitiveKey(key) ? redacted : redactJson(child, credentials)],
    ));
  }
  return value;
}
