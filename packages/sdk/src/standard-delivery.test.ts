import { afterEach, describe, expect, it, vi } from "vitest";
import { formatLog, toHex, zeroHash, type Hex, type RpcLog } from "viem";
import { extractStandardTransfer, standardPayout } from "@txcanvas/core";
import { standardFixture } from "./standard-delivery-fixture";
import { verifyStandardDelivery } from "./standard-delivery";

type Fixture = ReturnType<typeof standardFixture>;
const src = "https://origin.invalid/";
const dst = "https://destination.invalid/";
const wrong = toHex(345n, { size: 32 });

function request(f: Fixture) {
  return {
    source: f.source,
    destination: f.destination,
    hash: f.hash,
    destinationHash: f.source === 10 ? f.destinationHash : undefined,
    sourceUrl: src,
    destinationUrl: dst,
    offline: false,
    confirmed: true,
    signal: new AbortController().signal,
  };
}

function mock(f: Fixture) {
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    expect(init).toMatchObject({
      method: "POST",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    const req = JSON.parse(String(init.body));
    expect([src, dst]).toContain(String(url));
    const result = String(url) === src ? f.sourceRpc(req) : f.destinationRpc(req);
    return Response.json({ id: req.id, jsonrpc: "2.0", result });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
afterEach(() => vi.unstubAllGlobals());

describe("Standard Bridge receipt verification", () => {
  for (const direction of ["deposit", "withdrawal"] as const)
    for (const asset of ["ETH", "USDC.e"] as const) {
      it(direction + " verifies " + asset + " and the exact destination transfer", async () => {
        const f = standardFixture(asset, direction);
        mock(f);
        const result = await verifyStandardDelivery(request(f));
        expect(result).toMatchObject({
          status: "delivered",
          sender: f.sender,
          recipient: f.recipient,
          amount: f.amount,
          symbol: direction === "withdrawal" && asset === "USDC.e" ? "USDC" : asset,
          decimals: asset === "ETH" ? 18 : 6,
          messageHash: direction === "deposit" ? f.relayHash : f.withdrawalHash,
          destinationHash: f.destinationHash,
        });
        expect(f.calls.slice(0, 2).map((x) => x.method)).toEqual(["eth_chainId", "eth_chainId"]);
        const requests = f.calls.filter((r) => r.method === "eth_getTransactionReceipt");
        expect(requests.map((x) => x.params)).toEqual([[f.hash], [f.destinationHash]]);
      });
      it(direction + " rejects a failed relay as proof of " + asset + " payment", async () => {
        const f = standardFixture(asset, direction, "failed");
        mock(f);
        await expect(verifyStandardDelivery(request(f))).resolves.toMatchObject({ status: "failed" });
      });
      it(direction + " leaves " + asset + " unsettled without a destination receipt", async () => {
        const f = standardFixture(asset, direction, "pending");
        mock(f);
        await expect(verifyStandardDelivery(request(f))).resolves.toMatchObject({
          status: "pending",
          destinationHash: f.destinationHash,
        });
      });
    }

  it("does not infer delivery from a finalized portal or successful message alone", async () => {
    const f = standardFixture("ETH", "withdrawal");
    mock(f);
    await expect(
      verifyStandardDelivery({ ...request(f), destinationHash: undefined }),
    ).resolves.toMatchObject({ status: "executed" });
    expect(f.calls.filter((c) => c.method === "eth_getTransactionReceipt")).toHaveLength(1);
  });
  it("rejects the wrong networks, hashes or consent before disclosing a transaction", async () => {
    const f = standardFixture(),
      fn = mock(f);
    for (const change of [
      { confirmed: false },
      { offline: true },
      { source: 11155111 as const },
      { destination: 42161 as const },
      { hash: zeroHash },
      { destinationHash: "0x0" },
      { sourceUrl: "http://localhost" },
      { destinationUrl: "https://alice@x.invalid" },
      { signal: AbortSignal.abort() },
    ]) {
      await expect(verifyStandardDelivery({ ...request(f), ...change })).rejects.toThrow();
    }
    expect(fn).not.toHaveBeenCalled();
    f.destinationRpc = () => "0x2";
    await expect(verifyStandardDelivery(request(f))).rejects.toThrow(/network/);
    expect(f.calls.every((r) => r.method === "eth_chainId")).toBe(true);
  });
  it("drops the operation if an in-flight chain check is cancelled", async () => {
    const f = standardFixture(),
      controller = new AbortController();
    f.destinationRpc = () => {
      controller.abort();
      return "0xa";
    };
    mock(f);
    await expect(verifyStandardDelivery({ ...request(f), signal: controller.signal })).rejects.toThrow();
    expect(f.calls.every((r) => r.method === "eth_chainId")).toBe(true);
  });
  it("rejects unbound, removed, duplicated or out of order source events", async () => {
    for (const change of [
      (f: Fixture) => (f.sourceReceipt.logs[0].removed = true),
      (f: Fixture) => (f.sourceReceipt.logs[0].transactionHash = wrong),
      (f: Fixture) => (f.sourceReceipt.logs[0].logIndex = "0x00"),
      (f: Fixture) => (f.sourceReceipt.logs[1].data = zeroHash),
      (f: Fixture) => (f.sourceReceipt.logs[1].topics[1] = zeroHash),
      (f: Fixture) => (f.sourceReceipt.logs[1].address = f.sender),
      (f: Fixture) => f.sourceReceipt.logs.push({ ...f.sourceReceipt.logs[1], logIndex: "0xa" }),
      (f: Fixture) => f.sourceReceipt.logs.reverse(),
      (f: Fixture) => (f.sourceReceipt.logs[3].data = zeroHash),
      (f: Fixture) => (f.sourceReceipt.from = f.recipient),
    ]) {
      const f = standardFixture();
      change(f);
      mock(f);
      await expect(verifyStandardDelivery(request(f))).rejects.toThrow();
      expect(f.calls.filter((c) => c.method === "eth_getTransactionReceipt")).toHaveLength(1);
    }
  });
  it("rejects missing portal evidence or another withdrawal hash", async () => {
    for (const index of [0, 1, 2]) {
      const f = standardFixture("ETH", "withdrawal");
      mock(f);
      f.destinationReceipt.logs[index].topics[1] = wrong;
      await expect(verifyStandardDelivery(request(f))).rejects.toThrow();
    }
  });
  it("rejects false token transfers and conflicting relay evidence in both directions", async () => {
    for (const direction of ["deposit", "withdrawal"] as const) {
      for (const change of [
        (f: Fixture) => (f.destinationReceipt.logs[0].topics[2] = wrong),
        (f: Fixture) => (f.destinationReceipt.logs[0].data = wrong),
        (f: Fixture) => (f.destinationReceipt.logs[0].address = f.sender),
        (f: Fixture) => f.destinationReceipt.logs.splice(0, 1),
        (f: Fixture) => (f.destinationReceipt.logs[1].topics[1] = wrong),
        (f: Fixture) => (f.destinationReceipt.logs[2].topics[1] = wrong),
        (f: Fixture) => f.destinationReceipt.logs.push({ ...f.destinationReceipt.logs[0], logIndex: "0xa" }),
      ]) {
        const f = standardFixture("USDC.e", direction);
        change(f);
        mock(f);
        await expect(verifyStandardDelivery(request(f))).rejects.toThrow();
      }
    }
  });
  it("checks canonical blocks and pinned state even after matching logs", async () => {
    for (const [method, replacement] of [
      ["eth_getBlockByNumber", { number: "0x50", hash: zeroHash, transactions: [] }],
      ["eth_call", zeroHash],
      ["eth_call", "0x1"],
      ["eth_blockNumber", "0x45"],
    ] as const) {
      const f = standardFixture();
      const rpc = f.destinationRpc;
      f.destinationRpc = (req) => (req.method === method ? replacement : rpc(req));
      mock(f);
      await expect(verifyStandardDelivery(request(f))).rejects.toThrow();
    }
  });
  it("identifies a reverted derived deposit without trusting an arbitrary replacement hash", async () => {
    const f = standardFixture("ETH", "deposit", "failed");
    mock(f);
    f.destinationReceipt.status = "0x0";
    f.destinationReceipt.logs = [];
    await expect(verifyStandardDelivery(request(f))).resolves.toMatchObject({ status: "failed" });
    f.destinationReceipt.type = "0x2";
    await expect(verifyStandardDelivery(request(f))).rejects.toThrow();
  });
  it("requires an exact replay transaction and prior failed message state", async () => {
    const f = standardFixture();
    const rpc = f.destinationRpc;
    const receipt = f.destinationReceipt;
    const original = receipt.transactionHash;
    receipt.transactionHash = wrong;
    receipt.from = f.recipient;
    receipt.type = "0x2";
    for (const log of receipt.logs) log.transactionHash = wrong;
    let data: Hex = f.relay;
    f.destinationRpc = (req) => {
      if (req.method === "eth_getTransactionByHash")
        return { ...receipt, input: data, value: "0x0", hash: wrong };
      if (req.method === "eth_call") return toHex(1n, { size: 32 });
      return rpc(req);
    };
    mock(f);
    const req = { ...request(f), destinationHash: wrong };
    expect(wrong).not.toEqual(original);
    await expect(verifyStandardDelivery(req)).resolves.toMatchObject({ status: "delivered" });
    data = "0x";
    await expect(verifyStandardDelivery(req)).rejects.toThrow();
  });
  it("derives the deposit hash from the block-wide portal log index", () => {
    const f = standardFixture();
    const logs = f.sourceReceipt.logs.map((log) => formatLog(log as RpcLog));
    const transfer = extractStandardTransfer(1, 10, logs);
    expect(transfer.depositHash).toEqual(f.destinationHash);
    const shifted = logs.map((log) => ({ ...log, logIndex: log.logIndex! + 1 }));
    expect(extractStandardTransfer(1, 10, shifted).depositHash).not.toEqual(f.destinationHash);
    expect(() => standardPayout(transfer, logs, false)).toThrow();
  });
});
