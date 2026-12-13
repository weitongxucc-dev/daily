// This launcher is used only by isolated test profiles and is not packaged.
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { startHost as startSourceHost } from "../host.mjs";
import { createLicense, signInvite } from "../license.mjs";
import defaults from "../local-defaults.cjs";

if (!defaults.readEnv("DATA")) throw Error("Test host requires an explicit data directory");

if (process.argv[2] === "--regression-license") {
  const startHost = process.argv[3]
    ? (await import(pathToFileURL(resolve(process.argv[3])))).startHost
    : startSourceHost;
  const folder = resolve(defaults.data);
  const issuerFile = join(folder, "test-issuer.pem");
  if (!existsSync(issuerFile)) {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    mkdirSync(folder, { recursive: true });
    createLicense({ folder, publicKey }).activate(signInvite({
      codeId: randomUUID(),
      plan: "regression",
      tier: "personal",
      durationDays: 365,
      issuedAt: new Date().toISOString(),
    }, privateKey));
    writeFileSync(issuerFile, publicKey.export({ type: "spki", format: "pem" }));
  }
  await startHost({ publicKey: readFileSync(issuerFile) });
} else {
  const [issuerFile, clockFile, hostPath] = process.argv.slice(2);
  if (!issuerFile || !clockFile) throw Error("License test needs an issuer and clock");
  const startHost = hostPath ? (await import(pathToFileURL(resolve(hostPath)))).startHost : startSourceHost;
  await startHost({
    publicKey: readFileSync(issuerFile),
    clock: () => Number(readFileSync(clockFile, "utf8")),
  });
}
