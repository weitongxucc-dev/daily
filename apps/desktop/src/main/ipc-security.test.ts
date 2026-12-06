import assert from "node:assert/strict";
import { assertTrustedIpcSender } from "./ipc-security.ts";

const trustedWindow = {};
assert.doesNotThrow(() => assertTrustedIpcSender({ sender: trustedWindow }, trustedWindow));
assert.throws(() => assertTrustedIpcSender({ sender: {} }, trustedWindow), /Untrusted IPC sender/);
assert.throws(() => assertTrustedIpcSender({ sender: trustedWindow }, undefined), /Untrusted IPC sender/);
