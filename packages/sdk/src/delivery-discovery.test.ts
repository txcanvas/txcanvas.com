import { toHex } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deliveryFixture } from "./layerzero-delivery-fixture";
import { verifyTrackedDelivery } from "./delivery-discovery";

const sourceUrl = "https://source.invalid/",
  destinationUrl = "https://destination.invalid/";
const oldHash = toHex(321n, { size: 32 });
function fixture(asset: "ETH" | "USDT0", state: Parameters<typeof deliveryFixture>[1]) {
  const f = deliveryFixture(asset, state, "Morph");
  const input = {
    asset,
    source: f.source,
    destination: f.destination,
    hash: f.hash,
    signal: new AbortController().signal,
    offline: false,
    confirmed: true,
    sourceUrl,
    destinationUrl,
  };
  const old = deliveryFixture("ETH", "cached").destinationReceipt;
  const cached = {
    ...old,
    transactionHash: oldHash,
    logs: old.logs.map((l) => ({ ...l, transactionHash: oldHash })),
  };
  const filters: { topics: string[]; fromBlock: string; toBlock: string; address: string }[] = [];
  const paid = f.destinationReceipt.logs[asset === "ETH" ? 0 : 1];
  const options = {
    scanReply: { data: [] } as unknown,
    logs: [paid] as unknown,
    chain: toHex(f.destination),
    head: "0x50",
    history: false,
    corrupt: false,
    probes: 0,
  };
  let previous = false;
  const send = vi.fn(async (url: string, init: RequestInit) => {
    if (String(url) === "https://scan.layerzero-api.com/v1/messages/tx/" + f.hash)
      return Response.json(options.scanReply);
    const request = JSON.parse(String(init.body));
    const { id, method, params } = request;
    function reply(result: unknown) {
      return Response.json({ jsonrpc: "2.0", id, result });
    }
    if (String(url) === sourceUrl) return reply(f.sourceRpc(request));
    if (String(url) !== destinationUrl) throw Error("Unexpected request");
    if (method === "eth_chainId") return reply(options.chain);
    if (method === "eth_blockNumber") return reply(options.head);
    if (method === "eth_getTransactionReceipt") {
      previous = params[0] === oldHash;
      if (previous) return reply(cached);
    }
    if (previous && method === "eth_getBlockByNumber")
      return reply({ number: old.blockNumber, hash: old.blockHash, transactions: [oldHash] });
    if (options.history && method === "eth_call" && params[1] !== options.head) {
      options.probes++;
      if (options.corrupt) return reply("0x01");
    }
    if (method === "eth_getLogs") {
      filters.push(params[0]);
      if (options.history && BigInt(params[0].fromBlock) > 66n) return reply([]);
      return reply(options.logs);
    }
    return reply(f.destinationRpc(request));
  });
  vi.stubGlobal("fetch", send);
  return { f, input, filters, send, paid, options };
}
afterEach(() => {
  vi.unstubAllGlobals();
});
describe("consented delivery discovery", () => {
  it.each(["ETH", "USDT0"] as const)(
    "matches a bounded indexed %s payout then independently verifies both receipts",
    async (asset) => {
      const { f, input, send, filters, paid } = fixture(asset, "delivered");
      const result = await verifyTrackedDelivery(input);
      expect(result).toMatchObject({
        status: "delivered",
        recipient: f.recipient,
        received: f.received,
        destinationHash: f.destinationHash,
      });
      expect(filters).toEqual([
        { address: paid.address, topics: paid.topics, fromBlock: "0x1", toBlock: "0x50" },
      ]);
      expect(send.mock.calls.every(([url]) => [sourceUrl, destinationUrl].includes(String(url)))).toBe(true);
    },
  );
  it("finds a later ETH retry after the original cache entry has been spent", async () => {
    const { f, input, filters } = fixture("ETH", "retried");
    const result = await verifyTrackedDelivery({ ...input, destinationHash: oldHash });
    expect(filters).toHaveLength(1);
    expect(result).toMatchObject({ status: "delivered", destinationHash: f.destinationHash });
  });
  it("checks an explorer candidate only with explicit consent and falls back to RPC on no match", async () => {
    const { f, input, options, filters, send } = fixture("ETH", "cached");
    options.scanReply = {
      data: [
        {
          source: { tx: { txHash: f.hash } },
          destination: { tx: { txHash: f.destinationHash } },
          status: { name: "DELIVERED" },
          guid: f.guid,
          pathway: {
            srcEid: 30111,
            dstEid: 30184,
            sender: { address: "0xf1fcb4cbd57b67d683972a59b6a7b1e2e8bf27e6" },
            receiver: { address: f.destinationApp },
          },
        },
      ],
    };
    expect((await verifyTrackedDelivery(input)).status).toBe("pending");
    expect(send.mock.calls.every(([url]) => !String(url).includes("layerzero-api"))).toBe(true);
    expect(await verifyTrackedDelivery({ ...input, scan: true })).toMatchObject({
      destinationHash: f.destinationHash,
      status: "ready-to-retry",
      action: { kind: "retryReceiveToken" },
    });
    expect(filters).toEqual([]);
    const other = fixture("USDT0", "delivered");
    expect((await verifyTrackedDelivery({ ...other.input, scan: true })).status).toBe("delivered");
    expect(other.filters).toHaveLength(1);
  });
  it.each([
    ["ETH", "retried"],
    ["USDT0", "delivered"],
    ["ETH", "delivered"],
    ["ETH", "cached"],
  ] as const)(
    "rediscovers old %s %s receipts only after bounded historical state queries",
    async (asset, state) => {
      const { input, filters, options, f } = fixture(asset, state);
      options.history = true;
      options.head = "0x32000000";
      const result = await verifyTrackedDelivery({ ...input, historical: true });
      expect(result).toMatchObject({
        destinationHash: f.destinationHash,
        status: state === "cached" ? "ready-to-retry" : "delivered",
      });
      if (state === "cached") expect(result.action?.kind).toBe("retryReceiveToken");
      expect(filters).toHaveLength(2);
      for (const range of filters)
        expect(BigInt(range.toBlock) - BigInt(range.fromBlock)).toBeLessThan(1000n);
      expect(BigInt(filters[1].fromBlock)).toBeLessThanOrEqual(66n);
      expect(BigInt(filters[1].toBlock)).toBeGreaterThanOrEqual(66n);
      expect(options.probes).toBeGreaterThan(0);
      expect(options.probes).toBeLessThanOrEqual(66);
    },
  );
  it("treats invalid historical data as a failed lookup and skips old windows for later polls", async () => {
    const { input, options, filters } = fixture("USDT0", "delivered");
    options.history = true;
    options.corrupt = true;
    options.head = "0x100000";
    await expect(verifyTrackedDelivery({ ...input, historical: true })).rejects.toThrow(/historical/);
    expect(filters).toHaveLength(1);
    expect((await verifyTrackedDelivery({ ...input, historical: false })).status).toBe("executed");
    expect(options.probes).toBe(1);
  });
  it("keeps a cleared message unconfirmed without matching payment logs and never scans open ranges", async () => {
    const { input, options, filters } = fixture("USDT0", "delivered");
    options.logs = [];
    options.head = "0x100000";
    const result = await verifyTrackedDelivery(input);
    expect(result.status).toBe("executed");
    expect(result.destinationHash).toBeUndefined();
    expect(filters).toHaveLength(1);
    expect(BigInt(filters[0].toBlock) - BigInt(filters[0].fromBlock)).toBe(999n);
  });
  it("rejects missing consent, unexpected networks, cancellation and stale discovery evidence", async () => {
    const { input, options, send, filters, paid } = fixture("ETH", "delivered");
    for (const patch of [{ confirmed: false }, { offline: true }, { signal: AbortSignal.abort() }]) {
      await expect(verifyTrackedDelivery({ ...input, ...patch, scan: true })).rejects.toThrow();
    }
    expect(send).not.toHaveBeenCalled();
    const chain = options.chain;
    options.chain = "0x1";
    await expect(verifyTrackedDelivery({ ...input, scan: true })).rejects.toThrow();
    expect(filters).toHaveLength(0);
    expect(send.mock.calls.every(([url]) => !String(url).includes("layerzero-api"))).toBe(true);
    options.chain = chain;
    for (const logs of [
      [paid, paid],
      [{ ...paid, blockHash: oldHash }],
      [{ ...paid, logIndex: "0x70" }],
      [{ ...paid, removed: true }],
      [{ ...paid, data: "0x" }],
    ]) {
      options.logs = logs;
      await expect(verifyTrackedDelivery(input)).rejects.toThrow();
    }
  });
});
