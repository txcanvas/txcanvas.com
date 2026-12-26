import { bridgeTransfer, historyLimit, transferKey, type BridgeTransfer } from "@txcanvas/core";

export const deviceKey = "txcanvas.bridge-push.v1";

const stages = ["pending", "accepted", "shown", "opened", "unavailable", "unconfirmed"] as const;
const failures = ["transient", "subscription", "rejected", "timeout"] as const;
export type PushProgress = {
  link?: string;
  push: (typeof stages)[number];
  attempts?: number;
  nextPush?: number;
  shownAt?: number;
  openedAt?: number;
  pushError?: (typeof failures)[number];
  canRetry?: boolean;
};
export type Watch = {
  transfer: BridgeTransfer;
  state: "watching" | "delivered" | "failed" | "unavailable";
  notification?: PushProgress;
  checked?: number;
  expires: number;
  scan: boolean;
};
export type PushStatus = { watches: Watch[]; test?: PushProgress & { expires: number } };
type Subscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  confirmed: true;
};
export type Command =
  | { action: "list" | "clear" | "dismiss-test" }
  | { action: "stop"; key: string }
  | ({ action: "start"; transfer: BridgeTransfer; scan: boolean } & Subscription)
  | ({ action: "test" } & Subscription)
  | ({ action: "retry"; key: string; previousEndpoint?: string } & Subscription);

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
    throw new PushError(
      "Push settings changed or a limit was reached. Refresh push status before trying again.",
    );
  if (response.status === 400 && ["test", "start", "retry"].includes(command.action))
    throw new PushError(
      "Push settings were rejected. Try a browser that uses Google, Mozilla or Apple Web Push.",
    );
  if (!response.ok) throw new Error();
  return response.json();
}

function validDate(n: unknown) {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000;
}

function progress({
  link,
  push,
  attempts,
  nextPush,
  shownAt,
  openedAt,
  pushError,
  canRetry,
}: PushProgress): PushProgress {
  if (
    !stages.includes(push) ||
    (link !== undefined && (typeof link !== "string" || !/^[a-f0-9]{32}$/.test(link))) ||
    (attempts !== undefined && (!Number.isSafeInteger(attempts) || attempts < 0)) ||
    [nextPush, shownAt, openedAt].some((n) => n !== undefined && !validDate(n)) ||
    (pushError !== undefined && !failures.includes(pushError)) ||
    (canRetry !== undefined && typeof canRetry !== "boolean")
  )
    throw new Error();
  return { link, push, attempts, nextPush, shownAt, openedAt, pushError, canRetry };
}

export function canRetry(watch: Watch) {
  const message = watch.notification;
  return (
    watch.state === "delivered" &&
    message?.canRetry === true &&
    (message.push === "unavailable" || message.push === "unconfirmed")
  );
}

export async function sendCommand(command: Command, device: string): Promise<PushStatus> {
  const { watches, test } = await request(command, device);
  if (!Array.isArray(watches) || watches.length > historyLimit) throw new Error();
  const keys = new Set<string>();
  const rows: Watch[] = watches.map(({ transfer: raw, state, expires, checked, scan, ...notice }) => {
    const transfer = bridgeTransfer(raw);
    const key = transferKey(transfer);
    if (
      keys.has(key) ||
      !["watching", "delivered", "failed", "unavailable"].includes(state) ||
      (state === "delivered" && !transfer.destinationHash) ||
      (notice.push !== undefined && state !== "delivered") ||
      !validDate(expires) ||
      (checked !== undefined && !validDate(checked)) ||
      typeof scan !== "boolean"
    )
      throw new Error();
    keys.add(key);
    return {
      transfer,
      state,
      checked,
      expires,
      scan,
      notification: notice.push === undefined ? undefined : progress(notice),
    };
  });
  if (test !== undefined && !validDate(test.expires)) throw new Error();
  const links = rows.map((w) => w.notification?.link).filter(Boolean);
  if (test?.link) links.push(test.link);
  if (new Set(links).size !== links.length) throw new Error();
  if (command.action === "clear" && (rows.length || test)) throw new Error();
  if (command.action === "dismiss-test" && test) throw new Error();
  if (command.action === "test" && !test) throw new Error();
  if (command.action === "stop" && keys.has(command.key)) throw new Error();
  if (command.action === "start" && !keys.has(transferKey(command.transfer))) throw new Error();
  if (
    command.action === "retry" &&
    !rows.some((w) => transferKey(w.transfer) === command.key && w.state === "delivered")
  )
    throw new Error();
  return { watches: rows, test: test && { ...progress(test), expires: test.expires } };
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

async function subscribe(key: Uint8Array<ArrayBuffer>, renew: boolean) {
  const registration = await navigator.serviceWorker.register("/bridge-push.js", { updateViaCache: "none" });
  const pending = registration?.installing ?? registration?.waiting;
  if (pending && pending.state !== "activated") {
    await new Promise<void>((resolve, reject) => {
      pending.addEventListener("statechange", () => {
        if (pending.state === "activated") resolve();
        if (pending.state === "redundant") reject(new Error());
      });
    });
  }
  const { pushManager } = await navigator.serviceWorker.ready;
  const existing = await pushManager.getSubscription();
  const previous = existing?.options.applicationServerKey;
  if (
    !renew &&
    existing &&
    (!existing.expirationTime || existing.expirationTime > Date.now()) &&
    previous &&
    key.byteLength === previous.byteLength &&
    new Uint8Array(previous).every((b, i) => b === key[i])
  )
    return { subscription: existing };
  if (existing) await existing.unsubscribe();
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  return { subscription, previousEndpoint: existing?.endpoint };
}

export async function pushSubscription(renew: boolean) {
  const { publicKey } = await request({ action: "key" });
  if (typeof publicKey !== "string" || !/^[\w-]{87}$/.test(publicKey)) throw new Error();
  const key = Uint8Array.from(atob(publicKey.replaceAll("-", "+").replaceAll("_", "/") + "="), (c) =>
    c.charCodeAt(0),
  );
  if (key[0] !== 4) throw new Error();
  try {
    const { subscription, previousEndpoint } = await Promise.race([
      subscribe(key, renew),
      new Promise<never>((_, reject) => window.setTimeout(reject, 90000)),
    ]);
    const { p256dh, auth } = subscription.toJSON().keys ?? {};
    if (!/^[\w-]{87}$/.test(p256dh) || !/^[\w-]{22}$/.test(auth)) throw new Error();
    const details: Subscription = {
      endpoint: subscription.endpoint,
      keys: { p256dh, auth },
      confirmed: true,
    };
    return { details, previousEndpoint };
  } catch {
    throw new PushError(
      "Could not subscribe this browser. Check site permissions, network access and notification settings.",
    );
  }
}

export async function unsubscribe() {
  const registration = await navigator.serviceWorker?.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  await subscription?.unsubscribe();
}
