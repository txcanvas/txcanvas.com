import { bridgeTransfer, historyLimit, transferKey, type BridgeTransfer } from "@txcanvas/core";

export const deviceKey = "txcanvas.bridge-push.v1";
export type Watch = {
  transfer: BridgeTransfer;
  state: "watching" | "delivered" | "failed" | "unavailable";
  push?: "pending" | "accepted" | "unavailable";
  checked?: number;
  expires: number;
  scan: boolean;
};
export type Command =
  | { action: "list" | "clear" }
  | { action: "stop"; key: string }
  | { action: "start"; transfer: BridgeTransfer; endpoint: string; confirmed: true; scan: boolean };

export class PushError extends Error {}

async function request(command: Command | { action: "key" }, device?: string) {
  const response = await fetch("/api/bridge-watch", {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(device ? { Authorization: "Bearer " + device } : {}),
    },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 429)
    throw new PushError("Too many requests. Wait a minute and refresh push status.");
  if (response.status === 409)
    throw new PushError("Refresh push status and stop an existing watch before trying again.");
  if (!response.ok) throw new Error();
  return response.json();
}

function validDate(n: unknown) {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000;
}

export async function sendCommand(command: Command, device: string): Promise<Watch[]> {
  const { watches } = await request(command, device);
  if (!Array.isArray(watches) || watches.length > historyLimit) throw new Error();
  const keys = new Set<string>();
  const rows: Watch[] = watches.map(({ transfer: raw, state, expires, checked, scan, push }) => {
    const transfer = bridgeTransfer(raw);
    const key = transferKey(transfer);
    if (
      keys.has(key) ||
      !["watching", "delivered", "failed", "unavailable"].includes(state) ||
      (state === "delivered" && !transfer.destinationHash) ||
      (push !== undefined &&
        (state !== "delivered" || !["pending", "accepted", "unavailable"].includes(push))) ||
      !validDate(expires) ||
      (checked !== undefined && !validDate(checked)) ||
      typeof scan !== "boolean"
    )
      throw new Error();
    keys.add(key);
    return { transfer, state, checked, expires, scan, push };
  });
  if (command.action === "clear" && rows.length) throw new Error();
  if (command.action === "stop" && keys.has(command.key)) throw new Error();
  if (command.action === "start" && !keys.has(transferKey(command.transfer))) throw new Error();
  return rows;
}

// Request permission directly inside the click gesture, before any network or storage work.
export async function allowPush() {
  if (
    !window.isSecureContext ||
    !navigator.serviceWorker ||
    !window.PushManager ||
    !window.Notification ||
    !navigator.locks
  )
    throw new PushError(
      "Web Push is unavailable here. On iPhone or iPad, add TxCanvas to the Home Screen and open it there.",
    );
  const permission =
    Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permission !== "granted")
    throw new PushError("Push permission was not granted. Check notification settings for this site.");
}

export async function pushEndpoint() {
  const { publicKey } = await request({ action: "key" });
  if (typeof publicKey !== "string" || !/^[\w-]{87}$/.test(publicKey)) throw new Error();
  const key = Uint8Array.from(atob(publicKey.replaceAll("-", "+").replaceAll("_", "/") + "="), (c) =>
    c.charCodeAt(0),
  );
  if (key[0] !== 4) throw new Error();
  await navigator.serviceWorker.register("/bridge-push.js", { updateViaCache: "none" });
  const { pushManager } = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => window.setTimeout(reject, 15000)),
  ]);
  const existing = await pushManager.getSubscription();
  const previous = existing?.options.applicationServerKey;
  if (
    previous &&
    key.byteLength === previous.byteLength &&
    new Uint8Array(previous).every((b, i) => b === key[i])
  )
    return existing.endpoint;
  if (existing) await existing.unsubscribe();
  return (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })).endpoint;
}

export async function unsubscribe() {
  const registration = await navigator.serviceWorker?.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  await subscription?.unsubscribe();
}
