import { bridgeTransfer, historyLimit, rpcDefaults, transferKey, type BridgeTransfer } from "@txcanvas/core";
import { checkBridgeTransfer, type TransferStatus } from "@txcanvas/sdk";
import { notify, pushEndpoint } from "./push";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const maxActive = 3;

export type Command =
  | { action: "start"; transfer: BridgeTransfer; scan: boolean; endpoint: string }
  | { action: "stop"; key: string }
  | { action: "list" | "clear" };

export function parseCommand(body: Record<string, unknown>): Command {
  const { action, key, scan } = body;
  if (action === "list" || action === "clear") return { action };
  if (action === "stop" && typeof key === "string" && /^\d{1,12}-0x[\da-f]{64}$/.test(key))
    return { action, key };
  if (action === "start" && body.confirmed === true && typeof scan === "boolean") {
    const transfer = bridgeTransfer(body.transfer);
    if (!scan || transfer.kind === "ETH" || transfer.kind === "USDT0")
      return { action, transfer, scan, endpoint: pushEndpoint(body.endpoint) };
  }
  throw new Error("Invalid background check.");
}

type Watch = {
  transfer: BridgeTransfer;
  state: "watching" | "delivered" | "failed" | "unavailable";
  checked?: number;
  expires: number;
  scan: boolean;
  push?: "pending" | "accepted" | "unavailable";
};

export type Job = Watch & {
  id: string;
  endpoint?: string;
  started: number;
  next: number;
  errors: number;
};

export function view({ transfer, state, expires, checked, scan, push }: Job): Watch {
  return { transfer, state, expires, checked, scan, push };
}

// Each device gets one isolated object. Repeated starts never reset the
// deadline, change provider consent or resurrect a completed notification.
export function apply(jobs: Job[], cmd: Command, now: number): boolean {
  if (cmd.action === "clear") jobs.length = 0;
  if (cmd.action === "stop") {
    const i = jobs.findIndex((j) => transferKey(j.transfer) === cmd.key);
    if (i !== -1) jobs.splice(i, 1);
  }
  if (cmd.action !== "start") return true;
  const { transfer, scan, endpoint } = cmd;
  const existing = jobs.find((j) => transferKey(j.transfer) === transferKey(transfer));
  if (existing)
    return (
      existing.state === "watching" &&
      existing.scan === scan &&
      existing.endpoint === endpoint &&
      existing.transfer.destination === transfer.destination &&
      existing.transfer.kind === transfer.kind &&
      existing.transfer.destinationHash === transfer.destinationHash
    );
  if (jobs.length >= historyLimit || jobs.filter((j) => j.state === "watching").length >= maxActive)
    return false;
  jobs.push({
    id: crypto.randomUUID().replaceAll("-", ""),
    transfer,
    scan,
    endpoint,
    state: "watching",
    next: now + 5000,
    started: now,
    expires: now + 14 * day,
    errors: 0,
  });
  return true;
}

function finish(job: Job, now: number, state: "failed" | "unavailable" | "delivered") {
  job.state = state;
  job.expires = Math.min(now + day, job.expires);
  job.next = job.expires;
  job.errors = 0;
  if (state === "delivered") {
    job.push = "pending";
    job.next = now;
  } else delete job.endpoint;
}

function record(job: Job, now: number, report: TransferStatus) {
  job.checked = now;
  if (report.status === "delivered" && report.destinationHash) {
    job.transfer = bridgeTransfer({ ...job.transfer, destinationHash: report.destinationHash });
    return finish(job, now, "delivered");
  }
  if (report.status === "failed") return finish(job, now, "failed");
  job.errors = 0;
  const age = now - job.started;
  // Keep monitoring unverified exits, attestations, cached transfers and
  // manual claims. Only the corresponding payout receipt completes a watch.
  job.next = now + (age < hour ? minute : age < 6 * hour ? 5 * minute : 30 * minute);
}

// A separate alarm handles Web Push after recording evidence. Retrying a
// transient push failure never re-runs a transfer, a mint or a claim.
export async function advance(job: Job, secret: string, signal: AbortSignal) {
  if (job.state === "watching") {
    try {
      const { source, destination } = job.transfer;
      const result = await checkBridgeTransfer({
        transfer: job.transfer,
        confirmed: true,
        offline: false,
        scan: job.scan,
        historical: true,
        signal,
        sourceUrl: rpcDefaults[source],
        destinationUrl: rpcDefaults[destination],
      });
      signal.throwIfAborted();
      record(job, Date.now(), result);
    } catch {
      job.checked = Date.now();
      if (++job.errors >= 8) finish(job, job.checked, "unavailable");
      else job.next = job.checked + Math.min(2 ** job.errors, 60) * minute;
    }
  } else if (
    job.push === "pending" &&
    job.endpoint &&
    job.state === "delivered" &&
    job.transfer.destinationHash
  ) {
    try {
      job.push = (await notify(job.endpoint, secret, job.id, signal)) ? "accepted" : "unavailable";
    } catch {
      if (++job.errors < 4) {
        job.next = Date.now() + minute * 2 ** (job.errors - 1);
        return;
      }
      job.push = "unavailable";
    }
    delete job.endpoint;
    job.next = job.expires;
  }
}
