import { oftChains, stargateChains } from "@txcanvas/core";
import { padHex, toHex } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { trackLayerZero } from "./layerzero-status";

const hash = toHex(11n, { size: 32 });
const guid = toHex(22n, { size: 32 });
const destinationHash = toHex(33n, { size: 32 });
const input = {
  source: 10,
  destination: 8453,
  asset: "ETH",
  hash,
  confirmed: true,
  offline: false,
  signal: new AbortController().signal,
} as const;
const src = stargateChains.find((chain) => chain.chainId === 10)!;
const dst = stargateChains.find((chain) => chain.chainId === 8453)!;
const body = "0".repeat(24) + "12".repeat(20) + "00".repeat(7) + "45";
const pathway = {
  srcEid: src.eid,
  dstEid: dst.eid,
  sender: { address: src.tokenMessaging },
  receiver: { address: dst.tokenMessaging },
};
const message = {
  source: { tx: { txHash: hash, payload: "0x01000d" + body } },
  destination: { tx: { txHash: destinationHash } },
  status: { name: "DELIVERED", message: "untrusted provider content" },
  guid,
  pathway,
};

function mock(reply: unknown) {
  const send = vi.fn(async () => (reply instanceof Response ? reply : Response.json(reply)));
  vi.stubGlobal("fetch", send);
  return send;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LayerZero Scan", () => {
  it("only discloses the hash to the pinned endpoint once and reports bounded fields", async () => {
    const send = mock({ data: [message] });
    await expect(trackLayerZero(input)).resolves.toEqual({ status: "DELIVERED", guid, destinationHash });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("https://scan.layerzero-api.com/v1/messages/tx/" + hash, {
      signal: expect.any(AbortSignal),
      method: "GET",
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  });

  it("matches direct MegaETH USDT0 OFTs and optional transaction metadata", async () => {
    const a = oftChains.find((item) => item.chainId === 4326)!;
    const b = oftChains.find((item) => item.chainId === 57073)!;
    mock({
      data: [
        {
          source: { tx: { txHash: hash, payload: "0x" + body } },
          pathway: {
            srcEid: a.eid,
            dstEid: b.eid,
            sender: { address: padHex(a.oft) },
            receiver: { address: b.oft },
          },
          status: { name: "INFLIGHT" },
        },
      ],
    });
    await expect(
      trackLayerZero({ ...input, source: 4326, destination: 57073, asset: "USDT0" }),
    ).resolves.toEqual({ status: "INFLIGHT" });
  });

  it("reports pending without follow-up requests for 404 or an empty result", async () => {
    for (const reply of [new Response(null, { status: 404 }), { data: [] }]) {
      const send = mock(reply);
      await expect(trackLayerZero(input)).resolves.toEqual({ status: "PENDING" });
      expect(send).toHaveBeenCalledTimes(1);
    }
    mock({ data: [{ ...message, source: { tx: { txHash: hash } } }] });
    await expect(trackLayerZero(input)).resolves.toMatchObject({ status: "DELIVERED" });
  });

  it("requires a supported route, transaction hash and explicit online consent", async () => {
    const send = mock({});
    for (const changes of [
      { offline: true },
      { confirmed: false },
      { signal: AbortSignal.abort() },
      { destination: 10 },
      { source: 11155111 },
      { asset: "USDT0" },
      { hash: hash + "?token=x" },
      { hash: toHex(0n, { size: 32 }) },
    ] as const) {
      await expect(trackLayerZero({ ...input, ...changes })).rejects.toThrow();
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects ambiguous, mismatched, malformed or oversized explorer replies", async () => {
    const one = (change: object) => ({ data: [{ ...message, ...change }] });
    for (const reply of [
      { data: [message, message] },
      { data: [message], nextToken: "more" },
      {},
      one({ source: { tx: { txHash: destinationHash } } }),
      one({ pathway: { ...pathway, srcEid: 10 } }),
      one({ pathway: { ...pathway, dstEid: 8453 } }),
      one({ pathway: { ...pathway, sender: { address: src.pool } } }),
      one({ pathway: { ...pathway, receiver: { address: dst.pool } } }),
      one({ source: { tx: { txHash: hash, payload: "0x02000d" + body } } }),
      one({ source: { tx: { txHash: hash, payload: "0x010001" + body } } }),
      one({ source: { tx: { txHash: hash, payload: "0x01000d" + body + "ab" } } }),
      one({ status: { name: "unknown status" } }),
      one({ guid: "0x12" }),
      one({ destination: { tx: { txHash: "invalid" } } }),
      new Response('{"data":[{}],"data":[]}'),
      new Response(" ".repeat(131072) + '{"data":[]}'),
      new Response("private error", { status: 429 }),
    ]) {
      const send = mock(reply);
      await expect(trackLayerZero(input)).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it("discards a late response after the route is changed", async () => {
    const controller = new AbortController();
    vi.stubGlobal("fetch", async () => {
      controller.abort();
      return Response.json({ data: [message] });
    });
    await expect(trackLayerZero({ ...input, signal: controller.signal })).rejects.toThrow();
  });
});
