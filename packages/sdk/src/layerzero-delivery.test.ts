import {
  concatHex,
  encodeAbiParameters,
  parseAbiParameters,
  toFunctionSelector,
  toHex,
  zeroHash,
} from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deliveryFixture } from "./layerzero-delivery-fixture";
import { verifyLayerZeroDelivery } from "./layerzero-delivery";

type Fixture = ReturnType<typeof deliveryFixture>;
type Call = Parameters<Fixture["sourceRpc"]>[0];
type Override = (network: "source" | "destination", request: Call, result: unknown) => unknown;

const sourceUrl = "https://source.invalid/";
const destinationUrl = "https://destination.invalid/";
const word = (value: bigint) => toHex(value, { size: 32 });
const receive = "lzReceive((uint32,bytes32,uint64),address,bytes32,bytes,bytes)";

function selected(call: Call, signature: string) {
  const contract = call.params?.[0] as { data?: string } | undefined;
  return call.method === "eth_call" && contract?.data?.startsWith(toFunctionSelector(signature));
}

function setup(...options: Parameters<typeof deliveryFixture>) {
  const [asset, state] = options;
  const f = deliveryFixture(...options);
  const controller = new AbortController();
  const input = {
    source: f.source,
    destination: f.destination,
    asset,
    hash: f.hash,
    destinationHash: state === "pending" || state === "verified" ? undefined : f.destinationHash,
    sourceUrl,
    destinationUrl,
    offline: false,
    confirmed: true,
    signal: controller.signal,
  };

  const overrides: { adapt: Override } = { adapt: (_, __, result) => result };
  const http = vi.fn(async (url: string, init: RequestInit) => {
    expect([sourceUrl, destinationUrl]).toContain(String(url));
    expect(init).toMatchObject({
      method: "POST",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    const request = JSON.parse(String(init.body));
    const source = String(url) === sourceUrl;
    const original = source ? f.sourceRpc(request) : f.destinationRpc(request);
    const result = overrides.adapt(source ? "source" : "destination", request, original);
    return Response.json({ jsonrpc: "2.0", id: request.id, result });
  });
  vi.stubGlobal("fetch", http);
  const check = (adapt?: Override) => {
    if (adapt) overrides.adapt = adapt;
    return verifyLayerZeroDelivery(input);
  };
  const simulations = () => f.calls.filter((c) => c.method === "eth_call" && c.params?.[1] === "latest");
  return { f, input, check, http, controller, simulations };
}

afterEach(() => vi.unstubAllGlobals());

describe("LayerZero destination evidence", () => {
  it("makes no request without session consent, a supported path, both HTTPS URLs and valid hashes", async () => {
    const { input, http, controller, check } = setup("ETH", "delivered");
    for (const patch of [
      { offline: true },
      { confirmed: false },
      { hash: zeroHash },
      { hash: "0x12" },
      { destinationHash: zeroHash },
      { destinationHash: "0xzz" },
      { sourceUrl: "https://name:secret@source.invalid/" },
      { destinationUrl: "http://destination.invalid" },
      { destination: 10 },
      { destination: 2818 },
      { source: 11155111 },
    ] as const) {
      await expect(verifyLayerZeroDelivery({ ...input, ...patch })).rejects.toThrow();
    }
    controller.abort();
    await expect(check()).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
  });

  it("checks both chain IDs before disclosing hashes and discards results after cancellation", async () => {
    for (const wrong of ["source", "destination"]) {
      const { check, f } = setup("USDT0", "delivered");
      await expect(check((side, _, result) => (side === wrong ? "0x1" : result))).rejects.toThrow(/network/);
      expect(f.calls.every((r) => r.method === "eth_chainId")).toBe(true);
    }
    const { controller, check, f } = setup("ETH", "verified");
    await expect(
      check((_, call, result) => {
        if (call.method === "eth_getTransactionReceipt") controller.abort();
        return result;
      }),
    ).rejects.toThrow();
    expect(f.calls.at(-1)?.method).toBe("eth_getTransactionReceipt");
  });

  it.each([
    ["ETH", "Arbitrum"],
    ["USDT0", "Arbitrum"],
    ["USDT0", "Morph"],
  ] as const)(
    "matches the exact %s payout on the selected route (token network %s)",
    async (asset, network) => {
      const { f, check, simulations } = setup(asset, "delivered", network);
      const report = await check();
      expect(report).toMatchObject({
        status: "delivered",
        guid: f.guid,
        nonce: f.nonce,
        amount: f.amount,
        received: f.received,
        sender: f.sender,
        recipient: f.recipient,
      });
      expect(report.action).toBeUndefined();
      expect(simulations()).toEqual([]);
      expect(f.calls.filter((c) => c.method === "eth_getBlockByNumber")).toHaveLength(2);
      expect(f.calls.filter((c) => c.method === "eth_call").every((c) => c.params?.[1] === "0x50")).toBe(
        true,
      );
    },
  );

  it("distinguishes absent receipts, pending packets and cleared nonces without proving payment", async () => {
    for (const side of ["source", "destination"]) {
      const { check } = setup("ETH", "delivered");
      const report = await check((network, call, value) =>
        side === network && call.method === "eth_getTransactionReceipt" ? null : value,
      );
      expect(report.status).toBe("pending");
      expect(report.action).toBeUndefined();
    }
    for (const state of ["pending", "delivered", "cached"] as const) {
      const { check, input, simulations } = setup("ETH", state);
      input.destinationHash = undefined;
      const report = await check();
      expect(report.status).toBe(state === "delivered" ? "executed" : "pending");
      expect(report.action).toBeUndefined();
      expect(simulations()).toEqual([]);
    }
  });

  it("distinguishes a reverted source send from a reverted destination execution", async () => {
    for (const side of ["source", "destination"]) {
      const { check, simulations } = setup("ETH", "failed");
      await expect(
        check((network, call, result) =>
          network === side && call.method === "eth_getTransactionReceipt"
            ? { ...(result as object), status: "0x0", logs: [] }
            : result,
        ),
      ).rejects.toThrow(side === "source" ? /No packet/ : /Clear the destination hash/);
      expect(simulations()).toEqual([]);
    }
  });

  it("rejects wrong, orphaned, removed or inconsistent receipts and logs", async () => {
    const changes: Override[] = [
      (side, c, v) =>
        side === "source" && c.method === "eth_getTransactionReceipt"
          ? { ...(v as object), to: sourceUrl }
          : v,
      (side, c, v) =>
        side === "source" && c.method === "eth_getTransactionReceipt"
          ? { ...(v as object), from: "0x" + "77".repeat(20) }
          : v,
      (_, c, v) => (c.method === "eth_getTransactionReceipt" ? { ...(v as object), status: "0x0" } : v),
      (_, c, v) =>
        c.method === "eth_getTransactionReceipt" ? { ...(v as object), transactionHash: word(7n) } : v,
      (_, c, v) => (c.method === "eth_getBlockByNumber" ? { ...(v as object), hash: word(12n) } : v),
      (_, c, v) => (c.method === "eth_getBlockByNumber" ? { ...(v as object), transactions: [word(2n)] } : v),
      (_, c, v) => (c.method === "eth_blockNumber" ? "0x30" : v),
    ];
    for (const change of changes) {
      await expect(setup("ETH", "delivered").check(change)).rejects.toThrow();
    }
    for (const patch of [
      { removed: true },
      { transactionHash: word(6n) },
      { blockHash: word(12n) },
      { logIndex: "0x1" },
      { data: "0x123" },
      { topics: [zeroHash] },
      { address: "0x" + "55".repeat(20) },
    ]) {
      const { f, check } = setup("USDT0", "delivered");
      Object.assign(f.destinationReceipt.logs[0], patch);
      await expect(check()).rejects.toThrow();
    }
  });

  it("requires the original Stargate retry calldata and an empty cache for a standalone payout", async () => {
    const { f, check } = setup("ETH", "retried");
    expect((await check()).status).toBe("delivered");
    expect(f.calls.some((r) => r.method === "eth_getTransactionByHash")).toBe(true);
    for (const patch of [{ input: "0x" }, { to: f.endpoint }, { value: "0x1" }]) {
      await expect(
        setup("ETH", "retried").check((_, c, v) =>
          c.method === "eth_getTransactionByHash" ? { ...(v as object), ...patch } : v,
        ),
      ).rejects.toThrow();
    }
    await expect(
      setup("ETH", "retried").check((_, c, v) =>
        selected(c, "unreceivedTokens(bytes32,uint8)") ? f.cacheHash : v,
      ),
    ).rejects.toThrow(/conflict/);
  });
});

describe("LayerZero retry eligibility", () => {
  it("simulates the exact cached ETH payout on the pool and suppresses any consumed retry", async () => {
    const { f, check, simulations } = setup("ETH", "cached");
    await expect(check()).resolves.toMatchObject({
      status: "ready-to-retry",
      action: { kind: "retryReceiveToken", tx: { to: f.destinationPool, data: f.retryData, value: 0n } },
    });
    expect(simulations()).toHaveLength(1);
    expect(simulations()[0].params).toEqual([
      { to: f.destinationPool, data: f.retryData, value: "0x0" },
      "latest",
    ]);
    const spent = setup("ETH", "cached");
    const result = await spent.check((_, c, v) =>
      selected(c, "unreceivedTokens(bytes32,uint8)") ? zeroHash : v,
    );
    expect(result.status).toBe("executed");
    expect(result.action).toBeUndefined();
    expect(spent.simulations()).toEqual([]);
  });

  it.each([
    ["ETH", "verified", "Arbitrum"],
    ["ETH", "failed", "Arbitrum"],
    ["USDT0", "verified", "Arbitrum"],
    ["USDT0", "failed", "Morph"],
  ] as const)(
    "reconstructs the %s %s payload for zero-value execution with token route %s",
    async (asset, state, network) => {
      const { f, check, simulations } = setup(asset, state, network);
      const data = concatHex([
        toFunctionSelector(receive),
        encodeAbiParameters(parseAbiParameters("(uint32,bytes32,uint64),address,bytes32,bytes,bytes"), [
          f.origin,
          f.destinationApp,
          f.guid,
          f.message,
          "0x",
        ]),
      ]).toLowerCase();
      const result = await check();
      expect(result.status).toBe("ready-to-retry");
      expect(result.action).toEqual({ kind: "lzReceive", tx: { to: f.endpoint, value: 0n, data } });
      expect(simulations()).toHaveLength(1);
      expect(simulations()[0].params).toEqual([{ to: f.endpoint, data, value: "0x0" }, "latest"]);
    },
  );

  it("does not authorize a retry from an alert, a gap or a nilified packet", async () => {
    const payload = "inboundPayloadHash(address,uint32,bytes32,uint64)";
    const lazy = "lazyInboundNonce(address,uint32,bytes32)";
    const contiguous = "inboundNonce(address,uint32,bytes32)";
    const noPayload = setup("USDT0", "failed");
    expect((await noPayload.check((_, c, v) => (selected(c, payload) ? zeroHash : v))).status).toBe(
      "pending",
    );
    expect(noPayload.simulations()).toEqual([]);
    const gap = setup("ETH", "verified");
    expect(
      (await gap.check((_, c, v) => (selected(c, lazy) ? word(4n) : selected(c, contiguous) ? word(6n) : v)))
        .status,
    ).toBe("pending");
    expect(gap.simulations()).toEqual([]);
    for (const bad of [word(3n), word((1n << 256n) - 1n), "0x13"]) {
      await expect(
        setup("USDT0", "failed").check((_, c, v) => (selected(c, payload) ? bad : v)),
      ).rejects.toThrow();
    }
  });

  it("refuses mismatched peers, pool registrations, assets, caches and empty contract code", async () => {
    for (const [asset, state, signature] of [
      ["ETH", "verified", "peers(uint32)"],
      ["ETH", "verified", "stargateImpls(uint16)"],
      ["ETH", "cached", "unreceivedTokens(bytes32,uint8)"],
      ["ETH", "cached", "token()"],
      ["USDT0", "verified", "token()"],
    ] as const) {
      const { check, simulations } = setup(asset, state);
      await expect(check((_, c, v) => (selected(c, signature) ? word(3n) : v))).rejects.toThrow();
      expect(simulations()).toEqual([]);
    }
    await expect(
      setup("ETH", "verified").check((_, c, v) => (c.method === "eth_getCode" ? "0x" : v)),
    ).rejects.toThrow(/missing/);
  });

  it("rejects unexpected results and cancellation during simulation", async () => {
    const { check } = setup("ETH", "cached");
    await expect(check((_, c, v) => (c.params?.[1] === "latest" ? word(1n) : v))).rejects.toThrow(
      /simulation/,
    );
    const last = setup("USDT0", "failed");
    await expect(
      last.check((_, c, v) => {
        if (c.params?.[1] === "latest") last.controller.abort();
        return v;
      }),
    ).rejects.toThrow();
    expect(last.simulations()).toHaveLength(1);
  });
});
