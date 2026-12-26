import { describe, expect, it } from "vitest";
import {
  concatHex,
  encodeAbiParameters,
  encodePacked,
  keccak256,
  padHex,
  parseAbiParameters,
  toHex,
  toEventSelector,
  toFunctionSelector,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import {
  layerZeroRoute,
  extractLayerZeroTransfer,
  verifyLayerZeroDelivery,
  buildLayerZeroRetry,
} from "./layerzero-delivery";
import { oftChains } from "./oft";
import { stargateChains } from "./stargate";
import type { DraftChainId } from "./chains";

const sender: Address = "0x1111111111111111111111111111111111111111";
const recipient: Address = "0x2222222222222222222222222222222222222222";
const library = "0x3333333333333333333333333333333333333333";
const word = (n: bigint) => toHex(n, { size: 32 });
function log(address: Address, event: string, data: Hex, ...topics: Hex[]) {
  return { address, topics: [toEventSelector(event), ...topics], data };
}

function fixture(asset: "ETH" | "USDT0", source: DraftChainId = 10, destination: DraftChainId = 42161) {
  const route = { source, destination, asset };
  const { source: src, destination: dst } = layerZeroRoute(route);
  const isETH = asset === "ETH";
  const nonce = (1n << 64n) - 1n;
  const amount = isETH ? 1_000_000_000_000_000_000n : 1_000_000n;
  const units = isETH ? 1_000_001n : 1_000_000n;
  const received = isETH ? units * 10n ** 12n : units;
  const message = encodePacked(
    ["bytes", "bytes32", "uint64"],
    [isETH ? "0x01000d" : "0x", padHex(recipient), units],
  );
  const path = encodePacked(
    ["uint64", "uint32", "bytes32", "uint32", "bytes32"],
    [nonce, src.eid, padHex(src.app), dst.eid, padHex(dst.app)],
  );
  const guid = keccak256(path);
  const payloadHash = keccak256(concatHex([guid, message]));
  const cacheHash = keccak256(
    encodePacked(["uint32", "address", "uint256", "bytes"], [src.eid, recipient, received, "0x"]),
  );
  const packet = concatHex(["0x01", path, guid, message]);
  const packetLog = (bytes: Hex) =>
    log(
      src.endpoint,
      "PacketSent(bytes,bytes,address)",
      encodeAbiParameters(parseAbiParameters("bytes,bytes,address"), [bytes, "0x0003", library]),
    );
  const sent = log(
    src.pool ?? src.app,
    "OFTSent(bytes32,uint32,address,uint256,uint256)",
    encodeAbiParameters(parseAbiParameters("uint32,uint256,uint256"), [dst.eid, amount, received]),
    guid,
    padHex(sender),
  );
  const erc20 = "Transfer(address,address,uint256)";
  const burn = src.token
    ? [log(src.token, erc20, word(amount), padHex(sender), source === 1 ? padHex(src.app) : zeroHash)]
    : [];
  const mint = dst.token
    ? [
        log(
          dst.token,
          erc20,
          word(received),
          destination === 1 ? padHex(dst.app) : zeroHash,
          padHex(recipient),
        ),
      ]
    : [];
  const paid = log(
    dst.pool ?? dst.app,
    "OFTReceived(bytes32,uint32,address,uint256)",
    encodeAbiParameters(parseAbiParameters("uint32,uint256"), [src.eid, received]),
    guid,
    padHex(recipient),
  );
  const origin = [src.eid, padHex(src.app), nonce] as const;
  const delivered = log(
    dst.endpoint,
    "PacketDelivered((uint32,bytes32,uint64),address)",
    encodeAbiParameters(parseAbiParameters("(uint32,bytes32,uint64),address"), [origin, dst.app]),
  );
  const cacheData = encodeAbiParameters(parseAbiParameters("bytes32,uint8,uint32,address,uint256,bytes"), [
    guid,
    0,
    src.eid,
    recipient,
    received,
    "0x",
  ]);
  const cached = log(
    dst.pool ?? dst.app,
    "UnreceivedTokenCached(bytes32,uint8,uint32,address,uint256,bytes)",
    cacheData,
  );
  const logs = [...burn, packetLog(packet), sent];
  const transfer = extractLayerZeroTransfer({ ...route, logs });
  const verify = (...events: typeof logs) => verifyLayerZeroDelivery({ transfer, logs: events });
  return {
    route,
    src,
    dst,
    logs,
    packet,
    packetLog,
    transfer,
    nonce,
    amount,
    received,
    guid,
    payloadHash,
    cacheHash,
    message,
    origin,
    sent,
    delivered,
    cached,
    cacheData,
    paid,
    mint,
    verify,
  };
}

describe("direct LayerZero transfer evidence", () => {
  it("pins each EndpointV2 independently of the packet", () => {
    const common = "0x1a44076050125825900e736c501f859c50fe728c";
    const other = "0x6f475642a6e85809b1c36fa62763669b1b48dd5b";
    for (const [id, expected] of [
      [1, common],
      [10, common],
      [42161, common],
      [8453, common],
      [59144, common],
      [130, other],
      [1868, "0x4bcb6a963a9563c33569d7a512d35754221f3a19"],
      [57073, "0xca29f3a6f966cb2fc0de625f8f325c0c46dbe958"],
      [4326, other],
      [2818, other],
    ] as const) {
      const asset = stargateChains.some((x) => x.chainId === id) ? "ETH" : "USDT0";
      expect(
        layerZeroRoute({
          source: id,
          destination: id === 10 ? 42161 : 10,
          asset,
        }).source.endpoint.toLowerCase(),
      ).toBe(expected);
    }
    for (const id of [11155111, 10, 1946, 2818] as const) {
      expect(() => layerZeroRoute({ source: 10, destination: id, asset: "ETH" })).toThrow();
    }
  });

  for (const asset of ["ETH", "USDT0"] as const) {
    const chains = asset === "ETH" ? stargateChains : oftChains;
    for (const a of chains)
      for (const b of chains) {
        if (a === b) continue;
        it(
          asset +
            " checks settlement and reconstructs a zero-value execution on " +
            a.chainId +
            " → " +
            b.chainId,
          () => {
            const f = fixture(asset, a.chainId, b.chainId);
            expect(f.transfer).toMatchObject({
              sender,
              recipient,
              amount: f.amount,
              received: f.received,
              nonce: f.nonce,
              guid: f.guid,
              payloadHash: f.payloadHash,
            });
            expect(f.verify(...f.mint, f.paid, f.delivered)).toEqual({ kind: "delivered", retry: false });
            const data = concatHex([
              toFunctionSelector("lzReceive((uint32,bytes32,uint64),address,bytes32,bytes,bytes)"),
              encodeAbiParameters(parseAbiParameters("(uint32,bytes32,uint64),address,bytes32,bytes,bytes"), [
                f.origin,
                f.dst.app,
                f.guid,
                f.message,
                "0x",
              ]),
            ]);
            expect(
              buildLayerZeroRetry({ transfer: f.transfer, kind: "lzReceive", hash: f.payloadHash }),
            ).toEqual({ to: f.dst.endpoint, value: 0n, data: data.toLowerCase() });
          },
        );
      }
  }

  it("only matches direct packets emitted once on the selected source route", () => {
    const f = fixture("ETH");
    const [packet, sent] = f.logs;
    const altered = (byte: number) =>
      f.packetLog(("0x" + f.packet.slice(2, byte * 2 + 2) + "ff" + f.packet.slice(byte * 2 + 4)) as Hex);
    for (const logs of [
      [],
      [sent, packet],
      [packet, sent, sent],
      [packet, packet, sent],
      [{ ...packet, address: sender }, sent],
      [packet, { ...sent, removed: true }],
      [packet, { ...sent, topics: [sent.topics[0], zeroHash, sent.topics[2]] }],
      [packet, { ...sent, data: concatHex([sent.data, "0x00"]) }],
      [f.packetLog(concatHex([f.packet, "0x01"])), sent],
      ...[0, 9, 13, 45, 49, 81, 113, 115, 116, 155].map((offset) => [altered(offset), sent]),
    ])
      expect(() => extractLayerZeroTransfer({ ...f.route, logs })).toThrow();
    expect(() => extractLayerZeroTransfer({ ...f.route, logs: f.logs, destination: 8453 })).toThrow();
  });

  it("requires USDT custody by the exact Ethereum adapter in both directions", () => {
    const into = fixture("USDT0", 1, 10);
    const out = fixture("USDT0", 10, 1);
    const [locked, ...rest] = into.logs;
    const [released] = out.mint;
    for (const wrong of [zeroHash, padHex(sender), padHex(into.src.token!)]) {
      const lock = { ...locked, topics: [locked.topics[0], padHex(sender), wrong] };
      const unlock = { ...released, topics: [released.topics[0], wrong, padHex(recipient)] };
      expect(() => extractLayerZeroTransfer({ ...into.route, logs: [lock, ...rest] })).toThrow();
      expect(() => out.verify(unlock, out.paid, out.delivered)).toThrow();
    }
  });

  it("requires the exact USDT0 burn, mint, OFT receipt and delivery", () => {
    const f = fixture("USDT0");
    const [mint] = f.mint;
    expect(() => extractLayerZeroTransfer({ ...f.route, logs: f.logs.slice(1) })).toThrow();
    for (const events of [
      [f.paid, f.delivered],
      [mint, f.paid],
      [mint, f.delivered],
      [{ ...mint, data: word(1n) }, f.paid, f.delivered],
      [{ ...mint, address: recipient }, f.paid, f.delivered],
      [mint, f.paid, { ...f.delivered, data: zeroHash }],
      [mint, { ...f.paid, topics: [f.paid.topics[0], f.guid, padHex(sender)] }, f.delivered],
      [mint, f.paid, f.paid, f.delivered],
      [mint, f.delivered, f.paid],
      [f.paid, mint, f.delivered],
    ])
      expect(() => f.verify(...events)).toThrow();
    expect(() =>
      buildLayerZeroRetry({ transfer: f.transfer, kind: "retryReceiveToken", hash: f.cacheHash }),
    ).toThrow();
  });

  it("distinguishes cached ETH, initial delivery and the standalone payment retry", () => {
    const f = fixture("ETH");
    expect(f.verify(f.cached, f.delivered)).toEqual({ kind: "cached", retry: false });
    expect(f.verify(f.paid)).toEqual({ kind: "delivered", retry: true });
    expect(() => f.verify(f.delivered)).toThrow();
    expect(() => f.verify(f.cached)).toThrow();
    expect(() => f.verify(f.paid, f.cached, f.delivered)).toThrow();
    expect(() => f.verify({ ...f.cached, data: zeroHash }, f.delivered)).toThrow();
    const retry = { transfer: f.transfer, kind: "retryReceiveToken", hash: f.cacheHash } as const;
    expect(buildLayerZeroRetry(retry)).toEqual({
      to: f.dst.pool,
      value: 0n,
      data: concatHex([
        toFunctionSelector("retryReceiveToken(bytes32,uint8,uint32,address,uint256,bytes)"),
        f.cacheData,
      ]),
    });
    expect(() => buildLayerZeroRetry({ ...retry, hash: zeroHash })).toThrow();
    expect(() => buildLayerZeroRetry({ ...retry, hash: f.payloadHash })).toThrow();
    expect(() => buildLayerZeroRetry({ ...retry, kind: "lzReceive" })).toThrow();
    expect(() => buildLayerZeroRetry({ ...retry, transfer: { ...f.transfer, recipient: sender } })).toThrow();
  });
});
