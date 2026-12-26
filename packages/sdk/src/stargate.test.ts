import { stargateChains, type DraftChainId } from "@txcanvas/core";
import {
  concatHex,
  encodeAbiParameters,
  padHex,
  parseAbiParameters,
  toFunctionSelector,
  toHex,
  type Address,
} from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { quoteStargate } from "./stargate";

const recipient = "0x1111111111111111111111111111111111111111";
const refund = "0x2222222222222222222222222222222222222222";
const input = {
  source: 10,
  destination: 8453,
  amount: "1",
  recipient,
  refund,
  sourceUrl: "https://rpc.invalid/",
  offline: false,
  confirmed: true,
  signal: new AbortController().signal,
} as const;
const unit = 10n ** 12n;
const amount = 1_000_000n * unit;
const credit = 2_000_000n;
const capacity = credit * unit;
const word = (value: bigint) => toHex(value, { size: 32 });
const lookup = (chain: DraftChainId) => stargateChains.find((item) => item.chainId === chain)!;
const fee = concatHex([word(123456789n), word(0n)]);

function config(messaging: Address) {
  return concatHex([word(1n), word(2n), word(3n), padHex(messaging), word(5n), word(0n)]);
}

function receipt(
  received = amount - 100n * unit,
  sent = amount,
  upper = capacity,
  charge = received - sent,
  label = charge < 0n ? "protocol fee" : "reward",
) {
  return encodeAbiParameters(parseAbiParameters("(uint256,uint256),(int256,string)[],(uint256,uint256)"), [
    [unit, upper],
    charge ? [[charge, label]] : [],
    [sent, received],
  ]);
}

function responses(source: DraftChainId = 10, destination: DraftChainId = 8453): string[] {
  const src = lookup(source);
  return [
    toHex(source),
    "0x42",
    word(0n),
    word(BigInt(src.eid)),
    word(1n),
    word(6n),
    word(credit),
    config(src.tokenMessaging),
    word(13n),
    padHex(lookup(destination).tokenMessaging),
    receipt(),
    fee,
  ];
}

function mock(results: string[], abortAt?: { count: number; controller: AbortController }) {
  const reads: { method: string; params: unknown[] }[] = [];
  const send = vi.fn(async (url: string, init: RequestInit) => {
    expect(String(url)).toBe(input.sourceUrl);
    expect(init).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
    const { id, method, params } = JSON.parse(String(init.body));
    const result = results[reads.length];
    if (!result) throw new Error("Unexpected read");
    reads.push({ method, params });
    if (reads.length === abortAt?.count) abortAt.controller.abort();
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  vi.stubGlobal("fetch", send);
  return reads;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Stargate native ETH taxi quote", () => {
  it("checks the source snapshot, pool and peer before disclosing the exact direct route", async () => {
    const src = lookup(input.source);
    const dst = lookup(input.destination);
    const reads = mock(responses());
    await expect(quoteStargate(input)).resolves.toEqual({ minimum: "0.9999", nativeFeeWei: "123456789" });
    expect(reads.map((item) => item.method)).toEqual([
      "eth_chainId",
      "eth_blockNumber",
      ...Array(10).fill("eth_call"),
    ]);
    const tuple = "(uint32,bytes32,uint256,uint256,bytes,bytes,bytes)";
    const quote = concatHex([
      toFunctionSelector("quoteOFT(" + tuple + ")"),
      encodeAbiParameters(parseAbiParameters("(uint32,bytes32,uint256,uint256,bytes,bytes,bytes)"), [
        [dst.eid, padHex(recipient), amount, 990000n * unit, "0x", "0x", "0x"],
      ]),
    ]);
    const send = concatHex([
      toFunctionSelector("quoteSend(" + tuple + ",bool)"),
      encodeAbiParameters(parseAbiParameters("(uint32,bytes32,uint256,uint256,bytes,bytes,bytes),bool"), [
        [dst.eid, padHex(recipient), amount, 999900n * unit, "0x", "0x", "0x"],
        false,
      ]),
    ]);
    const call = (data: string, to = src.pool) => [{ to, data }, "0x42"];
    const eid = word(BigInt(dst.eid));
    expect(reads.slice(2).map((item) => item.params)).toEqual([
      call(toFunctionSelector("token()")),
      call(toFunctionSelector("localEid()")),
      call(toFunctionSelector("status()")),
      call(toFunctionSelector("sharedDecimals()")),
      call(concatHex([toFunctionSelector("paths(uint32)"), eid])),
      call(toFunctionSelector("getAddressConfig()")),
      call(
        concatHex([toFunctionSelector("assetIds(address)"), padHex(src.pool)]).toLowerCase(),
        src.tokenMessaging,
      ),
      call(concatHex([toFunctionSelector("peers(uint32)"), eid]), src.tokenMessaging),
      call(quote),
      call(send),
    ]);
    expect(JSON.stringify(reads)).not.toContain(refund.slice(2));
  });

  it("accepts exact and rewarded transfers between configured pools", async () => {
    for (const src of stargateChains) {
      const dst = src.chainId === 10 ? 42161 : 10;
      const replies = responses(src.chainId, dst);
      const rewarded = src.chainId === 10;
      replies[10] = receipt(rewarded ? amount + unit : amount);
      mock(replies);
      await expect(quoteStargate({ ...input, source: src.chainId, destination: dst })).resolves.toMatchObject(
        {
          minimum: rewarded ? "1.000001" : "1",
        },
      );
    }
  });

  it("requires explicit online access, supported endpoints, addresses and shared precision", async () => {
    mock([]);
    for (const changes of [
      { offline: true },
      { confirmed: false },
      { signal: AbortSignal.abort() },
      { source: 11155111 },
      { destination: 10 },
      { recipient: "bad" },
      { refund: "bad" },
      { amount: "0.0000001" },
      { sourceUrl: "https://secret@rpc.invalid/" },
    ] as const) {
      await expect(quoteStargate({ ...input, ...changes })).rejects.toThrow();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not continue a cancelled route or return a late fee", async () => {
    for (const count of [1, 10, 12]) {
      const controller = new AbortController();
      const reads = mock(responses(), { count, controller });
      await expect(quoteStargate({ ...input, signal: controller.signal })).rejects.toThrow();
      expect(reads).toHaveLength(count);
    }
  });

  it("rejects wrong chains, wrapped assets, paused pools, OFT paths and untrusted messaging contracts", async () => {
    for (const [index, value] of [
      [0, "0x1"],
      [1, "0x00"],
      [2, padHex(recipient)],
      [3, word(30110n)],
      [4, word(3n)],
      [5, word(18n)],
      [6, word(0n)],
      [6, word(999999n)],
      [6, word((1n << 64n) - 1n)],
      [6, word(1n << 64n)],
      [7, config(recipient)],
      [7, word(1n)],
      [8, word(1n)],
      [9, padHex(lookup(input.destination).pool)],
      [9, padHex(lookup(input.destination).tokenMessaging) + word(0n).slice(2)],
    ] as const) {
      const replies = responses();
      replies[index] = value;
      const reads = mock(replies);
      await expect(quoteStargate(input)).rejects.toThrow();
      expect(reads).toHaveLength(index + 1);
      expect(JSON.stringify(reads)).not.toContain(recipient.slice(2));
    }
  });

  it("rejects clipped, illiquid, inconsistent, dusty or out-of-range receipts", async () => {
    for (const value of [
      receipt(amount - unit, amount - unit),
      receipt(amount, amount, capacity - unit),
      receipt(amount - unit, amount, capacity, unit),
      receipt(amount - unit, amount, capacity, -unit, "reward"),
      receipt(amount - 1n),
      receipt(989999n * unit),
      receipt(capacity + unit),
      receipt(amount) + word(0n).slice(2),
      word(0n),
    ]) {
      const replies = responses();
      replies[10] = value;
      const reads = mock(replies);
      await expect(quoteStargate(input)).rejects.toThrow();
      expect(reads).toHaveLength(11);
    }
  });

  it("requires a positive, capped native fee and no LZ token fee", async () => {
    for (const value of [
      word(10n),
      concatHex([word(10n), word(1n)]),
      concatHex([word(0n), word(0n)]),
      concatHex([word(10n ** 18n + 1n), word(0n)]),
    ]) {
      const replies = responses();
      replies[11] = value;
      const reads = mock(replies);
      await expect(quoteStargate(input)).rejects.toThrow();
      expect(reads).toHaveLength(12);
    }
  });
});
