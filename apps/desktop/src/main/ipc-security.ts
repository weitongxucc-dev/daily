/** Minimal event shape needed to enforce the trusted BrowserWindow boundary. */
export interface IpcSenderEvent {
  sender: unknown;
}

export function assertTrustedIpcSender(event: IpcSenderEvent, trustedSender: unknown): void {
  if (!trustedSender || event.sender !== trustedSender) throw new Error("Untrusted IPC sender");
}
