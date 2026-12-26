import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkBridgeTransfer } from "@txcanvas/sdk";
import { rpcDefaults, transferKey } from "@txcanvas/core";
import { BridgeWatcher, default as api } from "../src";
import { advance, apply, parseCommand, view, type Job } from "../src/jobs";
import { notify, PushFailure } from "../src/push";

vi.mock("@txcanvas/sdk", () => ({ checkBridgeTransfer: vi.fn() }));
vi.mock("../src/push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/push")>()),
  notify: vi.fn(),
  identity: async () => ({ publicKey: "public" }),
}));

const hash = ("0x" + "1".repeat(64)) as `0x${string}`;
const destinationHash = ("0x" + "2".repeat(64)) as `0x${string}`;
const transfer = { kind: "standard", source: 1, destination: 10, hash, addedAt: 123 } as const;
const endpoint = "https://web.push.apple.com/" + "z".repeat(48);
const registration = { action: "start", transfer, confirmed: true, scan: false, endpoint };
const start = parseCommand(registration);
const now = 1900000000000;
const signal = new AbortController().signal;
const lookup = vi.mocked(checkBridgeTransfer);
const send = vi.mocked(notify);
function newJob() {
  const jobs: Job[] = [];
  expect(apply(jobs, start, now)).toBe(true);
  return jobs[0];
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
});
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

it("accepts only supported, explicitly confirmed checks and strips untrusted fields", () => {
  for (const fields of [
    { confirmed: false },
    { scan: true },
    { transfer: { ...transfer, destination: 1 } },
    { endpoint: "https://localhost/" + hash },
  ]) {
    expect(() => parseCommand({ ...registration, ...fields })).toThrow();
  }
  const parsed = parseCommand({
    ...registration,
    transfer: { ...transfer, amount: "42", signed: "ignored" },
    url: "https://bad.invalid",
  });
  expect(parsed).toEqual(start);
  const job = newJob();
  expect(view(job)).toEqual({ transfer, expires: now + 14 * 86400000, scan: false, state: "watching" });
});

it("bounds registrations, preserves the first deadline and protects other watches on stop", () => {
  const first = newJob();
  const jobs = [first];
  expect(apply(jobs, start, now + 900000)).toBe(true);
  expect(jobs).toEqual([first]);
  expect(jobs[0].expires).toBe(now + 14 * 86400000);
  expect(apply(jobs, parseCommand({ ...registration, endpoint: endpoint + "x" }), now)).toBe(false);
  for (const n of [2, 3, 4]) {
    const cmd = parseCommand({
      ...registration,
      transfer: { ...transfer, hash: "0x" + String(n).repeat(64) },
    });
    expect(apply(jobs, cmd, now)).toBe(n < 4);
  }
  apply(jobs, parseCommand({ action: "stop", key: transferKey(transfer) }), now);
  expect(jobs).toHaveLength(2);
  apply(jobs, { action: "clear" }, now);
  expect(jobs).toHaveLength(0);
});

it.each([
  "pending",
  "waiting",
  "claimed",
  "expired",
  "failed",
  "executed",
  "ready",
  "ready-to-retry",
  "delivered",
] as const)("does not push on %s without verified destination evidence", async (status) => {
  const job = newJob();
  lookup.mockResolvedValue({ status, detail: "ignored" });
  await advance(job, "secret", signal);
  expect(job.state).toBe(status === "failed" ? "failed" : "watching");
  expect(job.push).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
  expect(lookup).toHaveBeenCalledWith(
    expect.objectContaining({
      sourceUrl: rpcDefaults[1],
      destinationUrl: rpcDefaults[10],
      scan: false,
      offline: false,
      confirmed: true,
      historical: true,
    }),
  );
});

it("backs off provider errors and terminates without a delivery alert", async () => {
  const job = newJob();
  lookup.mockRejectedValue(new Error("private provider response"));
  for (let i = 0; i < 8; i++) {
    await advance(job, "secret", signal);
    expect(job.next).toBeGreaterThan(Date.now());
    vi.setSystemTime(job.next);
  }
  expect(job.state).toBe("unavailable");
  expect(job.endpoint).toBeUndefined();
  expect(JSON.stringify(job)).not.toContain("private");
  expect(send).not.toHaveBeenCalled();
});

it("stores only a verified hint, retries a transient push with the same topic and drops the endpoint", async () => {
  const job = newJob();
  lookup.mockResolvedValue({ status: "delivered", destinationHash, detail: "private", amount: 13n });
  send.mockRejectedValueOnce(new Error()).mockResolvedValue(true);
  await advance(job, "secret", signal);
  expect(job.push).toBe("pending");
  expect(job.transfer.destinationHash).toBe(destinationHash);
  expect(job.expires).toBe(now + 86400000);
  await advance(job, "secret", signal);
  expect(job.next).toBe(now + 60000);
  vi.setSystemTime(job.next);
  await advance(job, "secret", signal);
  await advance(job, "secret", signal);
  expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(lookup).toHaveBeenCalledOnce();
  expect(job.push).toBe("accepted");
  expect(job.endpoint).toBeUndefined();
  expect(JSON.stringify(view(job))).not.toMatch(/secret|private|endpoint|amount/);
});

it("stops sending to a revoked subscription", async () => {
  const job = newJob();
  lookup.mockResolvedValue({ status: "delivered", destinationHash, detail: "" });
  send.mockResolvedValue(false);
  for (let i = 0; i < 3; i++) await advance(job, "secret", signal);
  expect(job.push).toBe("unavailable");
  expect(job.endpoint).toBeUndefined();
  expect(send).toHaveBeenCalledOnce();
});

function object() {
  let rows: Job[] = [];
  let alarm: number | undefined;
  const store = {
    get: async () => structuredClone(rows),
    put: async (_key: string, items: Job[]) => {
      rows = structuredClone(items);
    },
    delete: async () => {
      rows = [];
    },
    setAlarm: async (at: number) => {
      alarm = at;
    },
    deleteAlarm: async () => {
      alarm = undefined;
    },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(store),
  };
  const watcher = new BridgeWatcher({ storage: store } as never, {} as never);
  return {
    call: async (cmd: unknown) =>
      watcher.fetch(new Request("https://internal/watch", { method: "POST", body: JSON.stringify(cmd) })),
    wake: () => watcher.alarm(),
    next: () => alarm,
    rows: () => rows,
  };
}

it("prevents a late result from overwriting a stopped, restarted or expired watch", async () => {
  const target = object();
  await target.call(start);
  const previous = target.rows()[0].id;
  expect(target.next()).toBe(now + 5000);
  vi.setSystemTime(now + 5000);
  lookup.mockImplementationOnce(async (options) => {
    await target.call({ action: "stop", key: transferKey(transfer) });
    expect(options.signal.aborted).toBe(true);
    await target.call(start);
    return { status: "delivered", detail: "", destinationHash };
  });
  await target.wake();
  expect(lookup).toHaveBeenCalledOnce();
  expect(target.rows()[0].id).not.toBe(previous);
  expect(target.rows()[0].state).toBe("watching");
  vi.setSystemTime(target.rows()[0].expires);
  await target.wake();
  expect(target.rows()).toEqual([]);
  expect(target.next()).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});

it("isolates device capabilities and rejects cross-origin, oversized and rate-limited requests", async () => {
  const target = object();
  const name = vi.fn((id: string) => id);
  const limiter = { limit: vi.fn(async () => ({ success: true })) };
  const env = {
    WATCHES: {
      idFromName: name,
      get: () => ({
        fetch: async (_: string, init: RequestInit) => target.call(JSON.parse(String(init.body))),
      }),
    },
    REQUESTS: limiter,
    STARTS: limiter,
  };
  async function call(body: object, token = "a".repeat(64), origin = "https://txcanvas.com") {
    const req = new Request("https://txcanvas.com/api/bridge-watch", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { Origin: origin, "Content-Type": "application/json", Authorization: "Bearer " + token },
    });
    return api.fetch(req as never, env as never);
  }
  expect((await call(registration, undefined, "https://other.invalid")).status).toBe(400);
  expect((await call({ action: "list" }, "invalid")).status).toBe(401);
  expect((await call({ ...registration, extra: "x".repeat(5121) })).status).toBe(400);
  expect(await (await call({ action: "key" })).json()).toEqual({ publicKey: "public" });
  expect(name).not.toHaveBeenCalled();
  const reply = await call(registration);
  expect(reply.headers.get("cache-control")).toBe("no-store");
  expect(await reply.text()).not.toMatch(/endpoint|secret|apple/);
  await call({ action: "list" }, "b".repeat(64));
  expect(name.mock.calls[0][0]).not.toBe("a".repeat(64));
  expect(name.mock.calls[0][0]).not.toEqual(name.mock.calls[1][0]);
  limiter.limit.mockResolvedValue({ success: false });
  expect((await call(registration)).status).toBe(429);
});

const device = "1".repeat(64);
const keys = { auth: "A".repeat(22), p256dh: "BA" + "A".repeat(85) };
const test = { action: "test", endpoint, keys, device } as const;
it("requires separate consent and valid subscription data for probes and manual retries", () => {
  expect(() => parseCommand(test)).toThrow();
  expect(() => parseCommand({ ...test, confirmed: true, keys: undefined })).toThrow();
  expect(() => parseCommand({ ...test, confirmed: true, keys: { ...keys, auth: "x" } })).toThrow();
  expect(() => parseCommand({ ...test, confirmed: true, action: "retry", key: "broken" })).toThrow();
  expect(parseCommand({ ...test, confirmed: true, transfer })).toEqual({ action: "test", endpoint, keys });
  expect(() => parseCommand({ action: "ack", receipt: device, device, stage: "opened" })).toThrow();
});

it("separates a test from bridge history and never polls an RPC for it", async () => {
  const target = object();
  const result = await (await target.call(test)).json();
  expect(JSON.stringify(result)).not.toMatch(/receipt|keys|endpoint|device|transfer|auth/);
  expect(result).toMatchObject({ watches: [], test: { push: "pending", expires: now + 900000 } });
  expect((await target.call(test)).status).toBe(409);
  send.mockResolvedValue(true);
  vi.setSystemTime(now + 1000);
  await target.wake();
  expect(lookup).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledOnce();
  const msg = send.mock.calls[0][4]!;
  expect(msg).toMatchObject({ device, keys, type: "test", link: expect.stringMatching(/^[0-9a-f]{32}$/) });
  expect(result).toMatchObject({ test: { link: msg.link } });
  expect(msg.link).not.toBe(msg.receipt);
  const ack = { action: "ack", device, receipt: msg.receipt };
  await target.call({ ...ack, stage: "shown", receipt: "0".repeat(32) });
  expect(target.rows()[0].push).toBe("accepted");
  vi.setSystemTime(now + 93000);
  await target.wake();
  expect(target.rows()[0].push).toBe("unconfirmed");
  expect(send).toHaveBeenCalledOnce();
  await target.call({ ...ack, stage: "shown" });
  expect(target.rows()[0].push).toBe("shown");
  await target.call({ ...ack, stage: "opened" });
  await target.call({ ...ack, stage: "shown" });
  expect(target.rows()[0].push).toBe("opened");
  expect(target.rows()[0].endpoint).toBeUndefined();
  expect(target.rows()[0].keys).toBeUndefined();
  await target.call({ action: "dismiss-test" });
  expect(target.next()).toBeUndefined();
  expect(target.rows()).toEqual([]);
});

it("preserves fast acknowledgements arriving before provider acceptance", async () => {
  const target = object();
  await target.call(test);
  send.mockImplementationOnce(async (_a, _b, _c, _s, message) => {
    await target.call({ action: "ack", stage: "opened", receipt: message!.receipt, device });
    return true;
  });
  vi.setSystemTime(now + 5000);
  await target.wake();
  expect(target.rows()[0].push).toBe("opened");
  expect(target.rows()[0].next).toBe(now + 900000);
});

it("gives unacknowledged payments one reminder then allows an explicit notification-only retry", async () => {
  const job = newJob();
  Object.assign(job, { keys, device });
  const retry = { action: "retry", key: transferKey(transfer), endpoint, keys, device } as const;
  expect(apply([job], retry, now)).toBe(false);
  lookup.mockResolvedValue({ status: "delivered", destinationHash, detail: "" });
  send.mockResolvedValue(true);
  await advance(job, "secret", signal);
  const receipt = job.receipt;
  await advance(job, "secret", signal);
  expect(job.push).toBe("accepted");
  expect(job.next).toBe(now + 600000);
  vi.setSystemTime(job.next);
  await advance(job, "secret", signal);
  expect(send.mock.calls[0][4]).toEqual(send.mock.calls[1][4]);
  expect(job.link).toMatch(/^[0-9a-f]{32}$/);
  const { link } = view(job);
  expect(link).toBe(job.link);
  expect(link).not.toBe(receipt);
  expect(link).not.toBe(job.id);
  expect(send.mock.calls[0][4]).toEqual({ type: "delivery", keys, device, receipt, link });
  expect(apply([job], { action: "ack", device, receipt: link!, stage: "opened" }, now)).toBe(false);
  vi.setSystemTime(job.next);
  await advance(job, "secret", signal);
  expect(job.push).toBe("unconfirmed");
  expect(view(job).canRetry).toBe(true);
  expect(apply([job], retry, Date.now())).toBe(true);
  expect(apply([job], retry, Date.now())).toBe(false);
  expect(job.receipt).not.toBe(receipt);
  expect(view(job).link).toBe(link);
  await advance(job, "secret", signal);
  expect(lookup).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledTimes(3);
  expect(job.transfer.destinationHash).toBe(destinationHash);
});

it("honors provider backoff, caps retries and distinguishes revoked subscriptions", async () => {
  const job = newJob();
  lookup.mockResolvedValue({ status: "delivered", destinationHash, detail: "" });
  await advance(job, "secret", signal);
  send.mockRejectedValueOnce(new PushFailure("transient", now + 150000)).mockRejectedValue(new Error());
  for (const delay of [150000, 120000, 240000]) {
    const before = Date.now();
    await advance(job, "secret", signal);
    expect(job.next - before).toBe(delay);
    vi.setSystemTime(job.next);
  }
  await advance(job, "secret", signal);
  expect(job.push).toBe("unavailable");
  expect(send).toHaveBeenCalledTimes(4);
  send.mockRejectedValue(new PushFailure("subscription"));
  const other = { ...newJob(), transfer: { ...transfer, hash: destinationHash } };
  const nextEndpoint = endpoint + "x";
  for (let i = 0; i < 3; i++) {
    expect(
      apply(
        [job, other],
        {
          action: "retry",
          key: transferKey(transfer),
          previousEndpoint: endpoint,
          endpoint: nextEndpoint,
          keys,
          device,
        },
        Date.now(),
      ),
    ).toBe(true);
    await advance(job, "secret", signal);
    expect(job.pushError).toBe("subscription");
    expect(other.endpoint).toBe(nextEndpoint);
  }
  expect(view(job).canRetry).toBe(false);
  expect(lookup).toHaveBeenCalledOnce();
});
