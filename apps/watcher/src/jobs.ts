import { bridgeTransfer, historyLimit, rpcDefaults, transferKey, type BridgeTransfer } from "@txcanvas/core";
import { checkBridgeTransfer, type TransferStatus } from "@txcanvas/sdk";
import { pushEndpoint, subscriptionKeys } from "./push";
import {
  acknowledge,
  begin,
  canRetry,
  dispatch,
  progress,
  revoke,
  uid,
  type Notice,
  type Probe,
  type Subscription,
} from "./notifications";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const maxActive = 3;

export type Command =
  | ({ action: "start"; transfer: BridgeTransfer; scan: boolean } & Subscription)
  | ({ action: "test" } & Subscription)
  | ({ action: "retry"; key: string; previousEndpoint?: string } & Subscription)
  | { action: "ack"; stage: "shown" | "opened"; receipt: string; device: string }
  | { action: "stop"; key: string }
  | { action: "list" | "clear" | "dismiss-test" };

export function parseCommand(body: Record<string, unknown>): Command {
  const { action, key, scan, receipt, device, stage } = body;
  if (action === "list" || action === "clear" || action === "dismiss-test") return { action };
  if (
    action === "ack" &&
    (stage === "shown" || stage === "opened") &&
    typeof receipt === "string" &&
    /^[a-f0-9]{32}$/.test(receipt) &&
    typeof device === "string" &&
    /^[a-f0-9]{64}$/.test(device)
  )
    return { action, stage, receipt, device };
  const valid = typeof key === "string" && /^\d{1,12}-0x[\da-f]{64}$/.test(key);
  if (action === "stop" && valid) return { action, key };
  if (body.confirmed === true) {
    const endpoint = pushEndpoint(body.endpoint);
    const keys = action === "start" && body.keys === undefined ? undefined : subscriptionKeys(body.keys);
    if (action === "test") return { action, endpoint, keys };
    if (action === "retry" && valid)
      return {
        action,
        key,
        endpoint,
        keys,
        previousEndpoint:
          body.previousEndpoint === undefined ? undefined : pushEndpoint(body.previousEndpoint),
      };
    if (action === "start" && typeof scan === "boolean") {
      const transfer = bridgeTransfer(body.transfer);
      if (!scan || transfer.kind === "ETH" || transfer.kind === "USDT0")
        return { action, transfer, scan, endpoint, keys };
    }
  }
  throw new Error("Invalid background check.");
}

export type Job = Notice & {
  transfer: BridgeTransfer;
  state: "watching" | "delivered" | "failed" | "unavailable";
  checked?: number;
  scan: boolean;
  started: number;
  errors: number;
};
export type Task = Job | Probe;

export function view({ transfer, state, expires, checked, scan, ...n }: Job) {
  return { transfer, state, expires, checked, scan, ...progress({ ...n, expires }) };
}
export function overview(tasks: Task[]) {
  const test = tasks.find((t) => t.state === "test");
  return {
    watches: tasks.filter((t) => t.state !== "test").map(view),
    test: test ? { expires: test.expires, ...progress(test) } : undefined,
  };
}

export function apply(tasks: Task[], cmd: Command, now: number): boolean {
  if (cmd.action === "ack") {
    const match = tasks.find((t) => t.receipt === cmd.receipt);
    if (!match) return false;
    acknowledge(match, cmd.stage, now);
    return true;
  }
  if (cmd.action === "clear") tasks.length = 0;
  if (cmd.action === "stop" || cmd.action === "dismiss-test") {
    const index = tasks.findIndex((t) =>
      cmd.action === "stop" ? t.state !== "test" && transferKey(t.transfer) === cmd.key : t.state === "test",
    );
    if (index !== -1) tasks.splice(index, 1);
  }
  if (cmd.action === "test") {
    if (tasks.some((t) => t.state === "test")) return false;
    const probe: Probe = {
      state: "test",
      id: uid(),
      device: cmd.device,
      keys: cmd.keys,
      endpoint: cmd.endpoint,
      next: now,
      expires: now + 15 * minute,
    };
    begin(probe, now);
    tasks.push(probe);
    return true;
  }
  const jobs = tasks.filter((t) => t.state !== "test");
  if (cmd.action === "retry") {
    const job = jobs.find((j) => transferKey(j.transfer) === cmd.key);
    if (job?.state !== "delivered" || !job.transfer.destinationHash || !canRetry(job, now)) return false;
    const subscription = { endpoint: cmd.endpoint, keys: cmd.keys, device: cmd.device };
    if (cmd.previousEndpoint)
      for (const other of jobs) {
        if (other.state === "watching" && other.endpoint === cmd.previousEndpoint)
          Object.assign(other, subscription, { id: uid(), next: now });
      }
    Object.assign(job, subscription, { id: uid(), manual: (job.manual ?? 0) + 1 });
    begin(job, now);
    return true;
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
  tasks.push({
    id: uid(),
    keys: cmd.keys,
    device: cmd.device,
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
    begin(job, now);
  } else revoke(job);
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
export async function advance(job: Task, secret: string, signal: AbortSignal) {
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
  } else if (job.state === "test" || (job.state === "delivered" && job.transfer.destinationHash)) {
    await dispatch(job, job.state === "test", secret, signal);
  }
}
