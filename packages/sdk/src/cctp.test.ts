import { cctpChains, cctpMessenger, cctpTransmitter, chainRegistry } from "@txcanvas/core";
import { concatHex, padHex, toFunctionSelector, toHex } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { quoteCctpFee, trackCctp } from "./cctp";

const hash = "0x" + "ab".repeat(32);
const nonce = toHex(77n, { size: 32 });
const attestation = "0x" + "11".repeat(64) + "1b";
const destinationUrl = "https://rpc.invalid";
const iris = "https://iris-api.circle.com/v2";
const route = { source: 1, destination: 8453, offline: false, confirmed: true } as const;
const fee = { ...route, fast: true, amount: "123.456789", signal: new AbortController().signal };
const track = { ...route, hash, destinationUrl, signal: new AbortController().signal };
const word = (value: bigint) => toHex(value, { size: 32 });
const uint32 = (value: number) => toHex(value, { size: 4 });

function complete(destination = 8453, expiry = 100n) {
  const source = cctpChains.find((c) => c.chainId === 1)!;
  const target = cctpChains.find((c) => c.chainId === destination)!;
  const message = concatHex([
    uint32(1),
    uint32(source.domain),
    uint32(target.domain),
    nonce,
    padHex(cctpMessenger),
    padHex(cctpMessenger),
    word(0n),
    uint32(1000),
    uint32(1000),
    uint32(1),
    padHex(source.usdc),
    padHex("0x1111111111111111111111111111111111111111"),
    word(1_000_000n),
    padHex("0x2222222222222222222222222222222222222222"),
    word(100n),
    word(50n),
    word(expiry),
  ]);
  return { cctpVersion: 2, status: "complete", message, attestation, eventNonce: nonce };
}

// All cases stub fetch. A missing fixture fails the test instead of reaching a network.
function mock(...responses: (Response | string)[]) {
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    const result = responses.shift();
    if (!result) throw new Error("Unexpected request");
    if (result instanceof Response) return result;
    const { id } = JSON.parse(String(init.body));
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  vi.stubGlobal("fetch", send);
  return send;
}

const irisMessage = (message: unknown) => Response.json({ sourceTxHash: hash, messages: [message] });
const chain = toHex(8453);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CCTP online controls", () => {
  it("validates consent, routes, transfer precision, hash and endpoint before any request", async () => {
    const send = mock();
    for (const changes of [
      { offline: true },
      { confirmed: false },
      { source: 8453 },
      { destination: 11155111 },
      { signal: AbortSignal.abort() },
    ] as const) {
      await expect(quoteCctpFee({ ...fee, ...changes })).rejects.toThrow();
      await expect(trackCctp({ ...track, ...changes })).rejects.toThrow();
    }
    for (const amount of ["0", "0.0000001", "10000000.01", "1e6"]) {
      await expect(quoteCctpFee({ ...fee, amount })).rejects.toThrow();
    }
    await expect(trackCctp({ ...track, hash: hash + "&nonce=1" })).rejects.toThrow();
    await expect(trackCctp({ ...track, destinationUrl: "https://secret@rpc.invalid" })).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  it("quotes decimal bps with integer ceiling and keeps amounts off the wire", async () => {
    const tiers = [
      { finalityThreshold: 2000, minimumFee: 0.01 },
      { finalityThreshold: 1000, minimumFee: 1.25 },
    ];
    const send = mock(Response.json(tiers), Response.json(tiers));
    await expect(quoteCctpFee(fee)).resolves.toEqual({ maxFee: "0.015433", bps: "1.25" });
    await expect(quoteCctpFee({ ...fee, fast: false })).resolves.toEqual({ maxFee: "0.000124", bps: "0.01" });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith(
      iris + "/burn/USDC/fees/0/6",
      expect.objectContaining({
        method: "GET",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        body: undefined,
      }),
    );
  });

  it("accepts a zero standard fee and refuses to substitute it for a missing fast tier", async () => {
    const tiers = [{ finalityThreshold: 2000, minimumFee: 0 }];
    mock(Response.json(tiers), Response.json(tiers));
    await expect(quoteCctpFee({ ...fee, fast: false })).resolves.toEqual({ maxFee: "0", bps: "0" });
    await expect(quoteCctpFee(fee)).rejects.toThrow();
  });

  it("rejects oversized, ambiguous, imprecise or invalid fees without retries", async () => {
    for (const data of [
      " ".repeat(65536) + '[{"finalityThreshold":1000,"minimumFee":1}]',
      '[{"finalityThreshold":1000,"minimumFee":1,"minimumFee":2}]',
      '[{"finalityThreshold":1000,"minimumFee":1.000000000000000001}]',
      '[{"finalityThreshold":1000,"minimumFee":"1"}]',
      '[{"finalityThreshold":1000,"minimumFee":-1}]',
      '[{"finalityThreshold":1000,"minimumFee":1},{"finalityThreshold":1000,"minimumFee":2}]',
    ]) {
      const send = mock(new Response(data));
      await expect(quoteCctpFee(fee)).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(1);
    }
  });
});

describe("one-shot CCTP tracking", () => {
  it("binds the requested hash, nonce, block and simulated calldata to the returned draft", async () => {
    const send = mock(chain, irisMessage(complete()), "0x63", word(0n), word(1n));
    const result = await trackCctp(track);
    expect(result).toMatchObject({
      status: "ready",
      claim: { nonce, amount: 1_000_000n, fee: 50n, tx: { to: cctpTransmitter, value: 0n } },
    });
    const calls = send.mock.calls;
    expect(calls).toHaveLength(5);
    expect(calls[1][0]).toBe(iris + "/messages/0?transactionHash=" + hash);
    expect(
      calls
        .filter(([url]) => url === destinationUrl)
        .map(([, init]) => {
          expect(init).toMatchObject({ credentials: "omit", redirect: "error", method: "POST" });
          const { method, params } = JSON.parse(String(init.body));
          return [method, params];
        }),
    ).toEqual([
      ["eth_chainId", []],
      ["eth_blockNumber", []],
      [
        "eth_call",
        [
          {
            to: cctpTransmitter,
            data: toFunctionSelector("usedNonces(bytes32)") + nonce.slice(2),
          },
          "0x63",
        ],
      ],
      ["eth_call", [{ to: cctpTransmitter, data: result.claim?.tx.data }, "0x63"]],
    ]);
  });

  it("uses Nitro's EVM block.number for expiry instead of comparing L1 and L2 heights", async () => {
    const send = mock(toHex(42161), irisMessage(complete(42161)), "0xffff", word(0n), word(99n), word(1n));
    expect((await trackCctp({ ...track, destination: 42161 })).status).toBe("ready");
    expect(JSON.parse(String(send.mock.calls[4][1].body)).params).toEqual([
      { to: chainRegistry[42161].contracts.multicall3.address, data: toFunctionSelector("getBlockNumber()") },
      "0xffff",
    ]);
  });

  it("does not disclose a hash to Circle on a mismatched RPC or after cancellation", async () => {
    const wrong = mock("0x1");
    await expect(trackCctp(track)).rejects.toThrow(/network/);
    expect(wrong).toHaveBeenCalledTimes(1);
    const controller = new AbortController();
    const send = mock().mockImplementationOnce(async () => {
      controller.abort();
      return Response.json({ jsonrpc: "2.0", id: 1, result: chain });
    });
    await expect(trackCctp({ ...track, signal: controller.signal })).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("returns pending without polling or simulating a draft", async () => {
    for (const response of [
      new Response(null, { status: 404 }),
      Response.json({ sourceTxHash: hash, messages: [] }),
      irisMessage({ cctpVersion: 2, status: "pending_confirmations" }),
    ]) {
      const send = mock(chain, response);
      await expect(trackCctp(track)).resolves.toEqual({ status: "pending" });
      expect(send).toHaveBeenCalledTimes(2);
    }
  });

  it("rejects mismatches, unsupported messages and broken attestations before contract calls", async () => {
    const item = complete();
    for (const response of [
      Response.json({ messages: [item], sourceTxHash: word(8n) }),
      Response.json({ messages: [item, item], sourceTxHash: hash }),
      irisMessage({ ...item, cctpVersion: 1 }),
      irisMessage({ ...item, status: "unknown" }),
      irisMessage({ ...item, eventNonce: word(42n) }),
      irisMessage({ ...item, attestation: "0x" }),
      irisMessage(complete(10)),
      irisMessage({ ...item, decodedMessage: { sourceDomain: "0", destinationDomain: "2" } }),
      new Response(null, { status: 429 }),
    ]) {
      const send = mock(chain, response);
      await expect(trackCctp(track)).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(2);
    }
  });

  it("does not offer a claim for used nonces or the first expired block", async () => {
    for (const used of [0n, 1n]) {
      const send = mock(chain, irisMessage(complete()), "0x64", word(used));
      await expect(trackCctp(track)).resolves.toEqual({ status: used ? "claimed" : "expired" });
      expect(send).toHaveBeenCalledTimes(4);
    }
  });

  it("requires a canonical unused nonce and a full true result from receiveMessage", async () => {
    for (const calls of [
      [word(2n)],
      ["0x00"],
      [word(0n), "0x1"],
      [word(0n), word(0n)],
      [word(0n), word(2n)],
    ]) {
      const send = mock(chain, irisMessage(complete()), "0x63", ...calls);
      await expect(trackCctp(track)).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(3 + calls.length);
    }
  });
});
