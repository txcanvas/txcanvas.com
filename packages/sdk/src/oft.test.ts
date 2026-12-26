import { oftChains, type DraftChainId } from "@txcanvas/core";
import { concatHex, encodeAbiParameters, padHex, parseAbiParameters, toFunctionSelector, toHex } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { quoteOft } from "./oft";

const recipient = "0x1111111111111111111111111111111111111111";
const refund = "0x2222222222222222222222222222222222222222";
const input = {
  source: 10,
  destination: 57073,
  amount: "1.000001",
  recipient,
  refund,
  sourceUrl: "https://rpc.invalid/",
  offline: false,
  confirmed: true,
  signal: new AbortController().signal,
} as const;

const amount = 1_000_001n;
const word = (value: bigint) => toHex(value, { size: 32 });
const fee = concatHex([word(123456789n), word(0n)]);
const lookup = (id: DraftChainId) => oftChains.find((item) => item.chainId === id)!;

function receipt(sent = amount, received = amount, max = 10_000_000n) {
  return encodeAbiParameters(parseAbiParameters("(uint256,uint256),(int256,string)[],(uint256,uint256)"), [
    [1n, max],
    [],
    [sent, received],
  ]);
}

function responses(source: DraftChainId = 10, destination: DraftChainId = 57073): string[] {
  return [
    toHex(source),
    "0x42",
    padHex(lookup(destination).oft),
    padHex(lookup(source).token),
    word(6n),
    receipt(),
    fee,
  ];
}

function mock(results: string[], onRead?: () => void) {
  const reads: { method: string; params: unknown[] }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    expect(String(url)).toBe(input.sourceUrl);
    expect(init).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
    const { id, method, params } = JSON.parse(String(init.body));
    const result = results[reads.length];
    if (!result) throw new Error("Unexpected read");
    reads.push({ method, params });
    onRead?.();
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  vi.stubGlobal("fetch", fetch);
  return reads;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("native USDT0 quotes", () => {
  it("pins every read to one block and quotes an empty-options native-only direct send", async () => {
    const src = lookup(input.source);
    const dst = lookup(input.destination);
    const reads = mock(responses());
    await expect(quoteOft(input)).resolves.toEqual({ minimum: input.amount, nativeFeeWei: "123456789" });
    expect(reads.map(({ method }) => method)).toEqual([
      "eth_chainId",
      "eth_blockNumber",
      "eth_call",
      "eth_call",
      "eth_call",
      "eth_call",
      "eth_call",
    ]);
    const tuple = "(uint32,bytes32,uint256,uint256,bytes,bytes,bytes)";
    const params = [dst.eid, padHex(recipient), amount, 990001n, "0x", "0x", "0x"] as const;
    const quote = concatHex([
      toFunctionSelector("quoteOFT(" + tuple + ")"),
      encodeAbiParameters(parseAbiParameters("(uint32,bytes32,uint256,uint256,bytes,bytes,bytes)"), [params]),
    ]);
    const send = concatHex([
      toFunctionSelector("quoteSend(" + tuple + ",bool)"),
      encodeAbiParameters(parseAbiParameters("(uint32,bytes32,uint256,uint256,bytes,bytes,bytes),bool"), [
        [dst.eid, padHex(recipient), amount, amount, "0x", "0x", "0x"],
        false,
      ]),
    ]);
    expect(reads.slice(2).map((item) => item.params)).toEqual([
      [
        { to: src.oft, data: concatHex([toFunctionSelector("peers(uint32)"), word(BigInt(dst.eid))]) },
        "0x42",
      ],
      [{ to: src.oft, data: toFunctionSelector("token()") }, "0x42"],
      [{ to: src.token, data: toFunctionSelector("decimals()") }, "0x42"],
      [{ to: src.oft, data: quote }, "0x42"],
      [{ to: src.oft, data: send }, "0x42"],
    ]);
    expect(JSON.stringify(reads)).not.toContain(refund.slice(2));
  });

  it("can quote each direction including the Ethereum lockbox", async () => {
    for (const source of [1, 10, 57073, 42161, 4326, 2818] as const) {
      for (const destination of [1, 10, 57073, 42161, 4326, 2818] as const) {
        if (source === destination) continue;
        mock(responses(source, destination));
        await expect(quoteOft({ ...input, source, destination })).resolves.toMatchObject({
          minimum: input.amount,
        });
      }
    }
  });

  it("checks consent and inputs before contacting any endpoint", async () => {
    const reads = mock([]);
    for (const changes of [
      { offline: true },
      { confirmed: false },
      { signal: AbortSignal.abort() },
      { source: 8453 },
      { destination: 10 },
      { amount: "0.0000001" },
      { refund: "bad" },
      { recipient: "bad" },
      { sourceUrl: "https://secret@rpc.invalid" },
    ] as const) {
      await expect(quoteOft({ ...input, ...changes })).rejects.toThrow();
    }
    expect(reads).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("stops after cancellation, before any contract addresses are sent", async () => {
    const controller = new AbortController();
    const reads = mock(responses(), () => controller.abort());
    await expect(quoteOft({ ...input, signal: controller.signal })).rejects.toThrow();
    expect(reads).toHaveLength(1);
  });

  it("stops on an unexpected network, contract identity, receipt or messaging fee", async () => {
    for (const [index, value] of [
      [0, "0x1"],
      [1, "0x00"],
      [2, word(0n)],
      [3, word(123n)],
      [4, word(18n)],
      [2, padHex(lookup(57073).oft) + word(0n).slice(2)],
      [5, receipt(amount - 1n)],
      [5, receipt(amount, amount - 1n)],
      [5, receipt(amount, amount + 1n)],
      [5, receipt(amount, amount, amount - 1n)],
      [5, receipt() + word(0n).slice(2)],
      [5, word(0n)],
      [6, concatHex([word(123n), word(1n)])],
      [6, word(1n)],
      [6, concatHex([word(0n), word(0n)])],
      [6, concatHex([word(10n ** 21n), word(0n)])],
    ] as const) {
      const replies = responses();
      replies[index] = value;
      const reads = mock(replies);
      await expect(quoteOft(input)).rejects.toThrow();
      expect(reads).toHaveLength(index + 1);
    }
  });
});
