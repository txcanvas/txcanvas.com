import { notify, PushFailure, type Keys } from "./push";

const minute = 60_000;
export type Subscription = { endpoint: string; keys?: Keys; device?: string };
export type Notice = Partial<Subscription> & {
  id: string;
  expires: number;
  next: number;
  receipt?: string;
  // A separate opaque navigation reference has no acknowledgement or read authority.
  link?: string;
  push?: "pending" | "accepted" | "shown" | "opened" | "unavailable" | "unconfirmed";
  pushError?: "transient" | "subscription" | "rejected" | "timeout";
  shownAt?: number;
  openedAt?: number;
  attempts?: number;
  reminders?: number;
  manual?: number;
  retryAt?: number;
};
export type Probe = Notice & { state: "test" };

export function revoke(n: Notice) {
  delete n.endpoint;
  delete n.keys;
  delete n.device;
}
export function uid() {
  return crypto.randomUUID().replaceAll("-", "");
}

export function begin(n: Notice, now: number) {
  n.push = "pending";
  n.next = now;
  n.attempts = 0;
  n.reminders = 0;
  delete n.pushError;
  delete n.retryAt;
  if (n.keys && n.device) {
    n.receipt = uid();
    n.link ??= uid();
  }
}

export function canRetry(n: Notice, now: number) {
  return (
    (n.push === "unavailable" || n.push === "unconfirmed") &&
    n.expires > now &&
    (n.manual ?? 0) < 3 &&
    (n.retryAt ?? 0) <= now
  );
}

export function progress(n: Notice) {
  if (!n.push) return {};
  const { push, attempts, shownAt, openedAt, pushError } = n;
  return {
    push,
    link: n.link,
    attempts,
    shownAt,
    openedAt,
    pushError,
    nextPush: push === "pending" && n.next < n.expires ? n.next : undefined,
    canRetry: canRetry(n, Date.now()),
  };
}

// A receipt permits only monotonic acknowledgement of one delivery. It
// conveys no read, registration or retry authority.
export function acknowledge(n: Notice, stage: "shown" | "opened", now: number) {
  if (n.push === "opened" || (n.push === "shown" && stage === "shown")) return;
  n.shownAt ??= now;
  if (stage === "opened") n.openedAt = now;
  n.attempts = Math.max(1, n.attempts ?? 0);
  n.push = stage;
  n.next = n.expires;
  delete n.pushError;
  revoke(n);
}

export async function dispatch(n: Notice, test: boolean, secret: string, signal: AbortSignal) {
  if (n.push === "accepted" && n.receipt) {
    if (test || n.reminders || (n.attempts ?? 0) >= 4) {
      n.push = "unconfirmed";
      n.pushError = "timeout";
      n.next = n.expires;
      revoke(n);
      return;
    }
    // A single reminder for an unacknowledged delivery. Keep the same
    // provider topic and browser tag so queued messages coalesce.
    n.reminders = 1;
    n.push = "pending";
  }
  if (n.push !== "pending" || !n.endpoint) return;
  const receipt =
    n.receipt && n.keys && n.device
      ? {
          type: test ? ("test" as const) : ("delivery" as const),
          device: n.device,
          receipt: n.receipt,
          link: n.link,
          keys: n.keys,
        }
      : undefined;
  const seconds = test ? 90 : 600;
  n.attempts = (n.attempts ?? 0) + 1;
  try {
    const ttl = Math.max(1, Math.min(receipt ? seconds : 3600, Math.ceil((n.expires - Date.now()) / 1000)));
    const accepted = await notify(n.endpoint, secret, n.id, signal, receipt, ttl);
    if (!accepted) throw new PushFailure("rejected");
    delete n.pushError;
    n.push = "accepted";
    if (receipt) {
      n.next = Math.min(n.expires, Date.now() + seconds * 1000);
      return;
    }
  } catch (error) {
    const failure = error instanceof PushFailure ? error : new PushFailure("transient");
    n.pushError = failure.reason;
    const now = Date.now();
    if (failure.reason === "transient") {
      const when = Math.max(failure.retryAt, now + minute * 2 ** (n.attempts - 1));
      if (n.attempts < 4 && when < n.expires) {
        n.next = when;
        return;
      }
      n.retryAt = failure.retryAt;
    }
    n.push = "unavailable";
  }
  revoke(n);
  n.next = n.expires;
}
