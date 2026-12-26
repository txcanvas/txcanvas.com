import { describe, expect, it } from "vitest";
import {
  decodeFunctionData,
  encodePacked,
  erc20Abi,
  getAddress,
  maxUint256,
  padHex,
  parseAbi,
  size,
  zeroAddress,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { decodeCall } from "./calldata";
import {
  buildCctpBurn,
  buildCctpClaim,
  cctpChains,
  cctpNetwork,
  cctpTestChains,
  cctpMessenger,
  cctpTransmitter,
  decodeCctpMessage,
} from "./cctp";

import { bridgeTransfer, historyRoutes, recognizeBridgeSend } from "./bridge-history";
import { cctpEvidence } from "./cctp-evidence";
const messenger = getAddress("0x28b5a0e9c621a5badaa536219b3a228c8168cf5d");
const transmitter = getAddress("0x81d40f21f12a8f0e3252bccb954d722d4c464b64");
const edgeMessenger = getAddress("0x98706a006bc632df31cadfcbd43f38887ce2ca5c");
const edgeTransmitter = getAddress("0x5b61381fc9e58e70efc13a4a97516997019198ee");
const base = getAddress("0x833589fcd6edb6e08f4c7c32d4f71b54bda02913");
const sender = "0x1111111111111111111111111111111111111111";
const recipient = "0x2222222222222222222222222222222222222222";
const burnAbi = parseAbi(["function depositForBurn(uint256,uint32,bytes32,address,bytes32,uint256,uint32)"]);
const claimAbi = parseAbi(["function receiveMessage(bytes,bytes) returns (bool)"]);
const route = { source: 8453, destination: 10 } as const;
const burn = { ...route, recipient, amount: "12.000001", maxFee: "0.01", fast: true };
const amount = 12_000_001n;
const maxFee = 10_000n;
const nonce = ("0x" + "ab".repeat(32)) as Hex;
const first = "11".repeat(64) + "1b";
const second = "22".repeat(64) + "1c";
const attestation = "0x" + first + second;
const word = (address: Address) => padHex(address.toLowerCase() as Hex, { size: 32 });
const fields = {
  version: 1,
  source: 6,
  destination: 2,
  nonce,
  from: word(messenger),
  to: word(messenger),
  caller: zeroHash as Hex,
  minimum: 1000,
  executed: 1000,
  bodyVersion: 1,
  token: word(base),
  recipient: word(recipient),
  amount,
  sender: word(sender),
  maxFee,
  fee: 9876n,
  expiration: 9007199254740993n,
};

function packed(overrides: Partial<typeof fields> = {}) {
  const f = { ...fields, ...overrides };
  return encodePacked(
    [
      "uint32",
      "uint32",
      "uint32",
      "bytes32",
      "bytes32",
      "bytes32",
      "bytes32",
      "uint32",
      "uint32",
      "uint32",
      "bytes32",
      "bytes32",
      "uint256",
      "bytes32",
      "uint256",
      "uint256",
      "uint256",
    ],
    [
      f.version,
      f.source,
      f.destination,
      f.nonce,
      f.from,
      f.to,
      f.caller,
      f.minimum,
      f.executed,
      f.bodyVersion,
      f.token,
      f.recipient,
      f.amount,
      f.sender,
      f.maxFee,
      f.fee,
      f.expiration,
    ],
  );
}
const message = packed();
const claim = { ...route, message, attestation };

describe("CCTP V2 direct native USDC", () => {
  it("keeps the 110 test routes isolated even when Circle domains match the mainnet", () => {
    const sandbox = cctpNetwork(11155111);
    expect(cctpTestChains.map((t) => [t.chainId, t.domain, t.usdc.toLowerCase()])).toEqual([
      [11155111, 0, "0x1c7d4b196cb0c7b01d743fbc6116a902379c7238"],
      [11155420, 2, "0x5fd84259d66cd46123540766be93dfe6d43130d7"],
      [84532, 6, "0x036cbd53842c5426634e7929541ec2318f3dcf7e"],
      [421614, 3, "0x75faf114eafb1bdbe2f0316df893fd58ce46aa4d"],
      [4801, 14, "0x66145f38cbac35ca6f1dfb4914df98f1614aea88"],
      [1301, 10, "0x31d0220469e10c4e71834a79b1f276d740d3768f"],
      [763373, 21, "0xfabab97dce620294d2b0b0e46c68964e326300ac"],
      [2910, 30, "0x7433b41c6c5e1d58d4da99483609520255ab661b"],
      [59141, 11, "0xfece4462d57bd51a6a552365a011b95f0e16d9b7"],
      [812242, 12, "0x6d7f141b6819c2c9cc2f818e6ad549e7ca090f8f"],
      [33431, 28, "0x2d9f7cad728051aa35ecdc472a14cf8cdf5cfd6b"],
    ]);
    expect(sandbox.messenger.toLowerCase()).toBe("0x8fe6b999dc680ccfdd5bf7eb0974218be2542daa");
    expect(sandbox.transmitter.toLowerCase()).toBe("0xe737e5cebeeba77efe34d4aa090756590b1ce275");
    expect(historyRoutes.filter((r) => r.kind === "USDC")).toHaveLength(220);
    for (const from of cctpTestChains) {
      for (const to of cctpTestChains) {
        const pair = { source: from.chainId, destination: to.chainId };
        if (from === to) {
          expect(() => buildCctpBurn({ ...burn, ...pair })).toThrow();
          continue;
        }
        const { tx, approval } = buildCctpBurn({ ...burn, ...pair });
        expect(tx.to).toBe(sandbox.messenger);
        expect(approval.to).toBe(from.usdc);
        expect(decodeFunctionData({ abi: erc20Abi, data: approval.data }).args).toEqual([
          sandbox.messenger,
          amount,
        ]);
        expect(recognizeBridgeSend(pair.source, tx)).toEqual({ ...pair, kind: "USDC" });
        expect(recognizeBridgeSend(pair.source, { ...tx, to: messenger })).toBeUndefined();
        const body = packed({
          from: word(sandbox.messenger),
          to: word(sandbox.messenger),
          source: from.domain,
          destination: to.domain,
          token: word(from.usdc),
        });
        const receive = buildCctpClaim({ ...pair, message: body, attestation });
        expect(receive.tx.to).toBe(sandbox.transmitter);
        const proof = cctpEvidence(body);
        expect(proof.sent.address).toBe(sandbox.transmitter);
        expect(proof.received.address).toBe(sandbox.transmitter);
        expect(proof.mint.address).toBe(to.usdc);
        expect(proof.payout.address).toBe(sandbox.messenger);
        expect(() =>
          buildCctpClaim({
            source: cctpChains.find((c) => c.domain === from.domain)!.chainId,
            destination: cctpChains.find((c) => c.domain === to.domain)!.chainId,
            message: body,
            attestation,
          }),
        ).toThrow();
      }
      for (const main of cctpChains) {
        for (const [source, destination] of [
          [from.chainId, main.chainId],
          [main.chainId, from.chainId],
        ] as const) {
          expect(() => buildCctpBurn({ ...burn, source, destination })).toThrow();
          expect(() =>
            bridgeTransfer({ source, destination, hash: nonce, kind: "USDC", addedAt: 1 }),
          ).toThrow();
        }
      }
    }
  });
  it("uses the eleven mainnet domains and native token contracts", () => {
    expect(cctpMessenger).toBe(messenger);
    expect(cctpTransmitter).toBe(transmitter);
    expect(cctpChains.map(({ chainId, domain, usdc }) => [chainId, domain, usdc.toLowerCase()])).toEqual([
      [1, 0, "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"],
      [10, 2, "0x0b2c639c533813f4aa9d7837caf62653d097ff85"],
      [8453, 6, "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"],
      [42161, 3, "0xaf88d065e77c8cc2239327c5edb3a432268e5831"],
      [480, 14, "0x79a02482a880bce3f13e09da970dc34db4cd24d1"],
      [130, 10, "0x078d782b760474a361dda0af3839290b0ef57ad6"],
      [57073, 21, "0x2d270e6886d130d724215a266106e6832161eaed"],
      [2818, 30, "0xcfb1186f4e93d60e60a8bdd997427d1f33bc372b"],
      [59144, 11, "0x176211869ca2b568f2a7d4ee941e073a821ee1ff"],
      [81224, 12, "0xd996633a415985dbd7d6d12f4a4343e31f5037cf"],
      [3343, 28, "0x98d2919b9a214e6fa5384ac81e6864ba686ad74c"],
    ]);
  });

  it("uses the source token, destination domain and exact approval in all 110 mainnet directions", () => {
    for (const src of cctpChains) {
      for (const dst of cctpChains) {
        const selected = { source: src.chainId, destination: dst.chainId };
        if (src === dst) {
          expect(() => buildCctpBurn({ ...burn, ...selected })).toThrow();
          continue;
        }
        const from = src.chainId === 3343 ? edgeMessenger : messenger;
        const to = dst.chainId === 3343 ? edgeMessenger : messenger;
        const destinationTransmitter = dst.chainId === 3343 ? edgeTransmitter : transmitter;
        const result = buildCctpBurn({ ...burn, ...selected });
        expect(recognizeBridgeSend(src.chainId, result.tx)).toEqual({ ...selected, kind: "USDC" });
        const otherMessenger = src.chainId === 3343 ? messenger : edgeMessenger;
        expect(recognizeBridgeSend(src.chainId, { ...result.tx, to: otherMessenger })).toBeUndefined();
        expect(result).toMatchObject({
          amount,
          maxFee,
          recipient,
          minFinalityThreshold: 1000,
          tx: { to: from, value: 0n },
          approval: { to: src.usdc, value: 0n },
        });
        expect(decodeFunctionData({ abi: erc20Abi, data: result.approval.data })).toEqual({
          functionName: "approve",
          args: [from, amount],
        });
        const deposit = decodeFunctionData({ abi: burnAbi, data: result.tx.data });
        expect(deposit.args).toEqual([amount, dst.domain, word(recipient), src.usdc, zeroHash, maxFee, 1000]);
        const bytes = packed({
          from: word(from),
          to: word(to),
          source: src.domain,
          destination: dst.domain,
          token: word(src.usdc),
        });
        const received = buildCctpClaim({ ...selected, message: bytes, attestation });
        expect(received).toMatchObject({ ...selected, recipient, sender, amount, maxFee, nonce });
        expect(received.tx).toMatchObject({ to: destinationTransmitter, value: 0n });
        const proof = cctpEvidence(bytes);
        expect(proof.sent.address).toBe(src.chainId === 3343 ? edgeTransmitter : transmitter);
        expect(proof.mint.address).toBe(dst.usdc);
        expect(proof.payout.address).toBe(to);
        expect(proof.received.address).toBe(destinationTransmitter);
        expect(proof.received.data.slice(66, 130).toLowerCase()).toBe(word(from).slice(2));
      }
    }
  });

  it("builds Standard at both boundaries, with a zero or explicit nonzero cap", () => {
    for (const [input, cap, units] of [
      ["0.000001", "0", 1n],
      ["10000000", "0.01", 10_000_000_000_000n],
    ] as const) {
      const draft = buildCctpBurn({ ...burn, fast: false, amount: input, maxFee: cap });
      expect(draft.amount).toBe(units);
      expect(decodeFunctionData({ abi: burnAbi, data: draft.tx.data }).args).toEqual([
        units,
        2,
        word(recipient),
        base,
        zeroHash,
        cap === "0" ? 0n : maxFee,
        2000,
      ]);
      expect(decodeCall(draft.tx.data).signature).toBe(
        "depositForBurn(uint256,uint32,bytes32,address,bytes32,uint256,uint32)",
      );
    }
  });

  it("rejects unsupported chains, malformed amounts, unsafe recipients and invalid fee budgets", () => {
    for (const patch of [
      { source: 11155111 },
      { destination: 7777777 },
      { destination: 34443 },
      { amount: "" },
      { amount: "0" },
      { amount: "1.0000001" },
      { amount: "1e2" },
      { amount: "-1" },
      { amount: "10000000.000001" },
      { amount: String(maxUint256) },
      { maxFee: "0" },
      { maxFee: "" },
      { maxFee: "-1" },
      { maxFee: "0.0000001" },
      { maxFee: burn.amount },
      { maxFee: "13" },
      { recipient: zeroAddress },
      { recipient: transmitter },
      { recipient: edgeMessenger },
      { recipient: edgeTransmitter },
      { recipient: base },
      { recipient: messenger },
      { recipient: "invalid" },
    ] as const)
      expect(() => buildCctpBurn({ ...burn, ...patch })).toThrow();
  });

  it("preserves the original message, fee, expiry and signature bytes in the claim", () => {
    expect(size(message)).toBe(376);
    const draft = buildCctpClaim(claim);
    expect(decodeCctpMessage(message)).toEqual({
      ...route,
      amount,
      maxFee,
      sender,
      recipient,
      fee: fields.fee,
      nonce,
      expirationBlock: fields.expiration,
      minFinalityThreshold: 1000,
      finalityThresholdExecuted: 1000,
    });
    expect(decodeCall(draft.tx.data).signature).toBe("receiveMessage(bytes,bytes)");
    expect(decodeFunctionData({ abi: claimAbi, data: draft.tx.data }).args).toEqual([message, attestation]);
    expect(() => buildCctpClaim({ ...claim, source: 1 })).toThrow(/selected/);
    expect(() => buildCctpClaim({ ...claim, destination: 1 })).toThrow(/selected/);
  });

  it("accepts Standard, a finalized Fast request and expiry-free finalized messages", () => {
    for (const minimum of [1000, 2000]) {
      const message = packed({
        minimum,
        executed: 2000,
        expiration: 0n,
        fee: 0n,
        maxFee: minimum === 2000 ? 0n : maxFee,
      });
      const draft = buildCctpClaim({ ...claim, message, attestation: "0x" + first });
      expect(draft).toMatchObject({
        minFinalityThreshold: minimum,
        finalityThresholdExecuted: 2000,
        expirationBlock: 0n,
        fee: 0n,
      });
    }
  });

  it("rejects other protocols, unassigned nonces, hooks, unsafe addresses and mismatched transfers", () => {
    const nonEvm = ("0x01" + "00".repeat(11) + recipient.slice(2)) as Hex;
    for (const overrides of [
      { version: 0 },
      { bodyVersion: 2 },
      { source: 1 },
      { destination: 99 },
      { destination: 6 },
      { nonce: zeroHash },
      { caller: word(sender) },
      { from: word(sender) },
      { to: word(transmitter) },
      { destination: 28 },
      { source: 28, token: word("0x98d2919b9a214e6fa5384ac81e6864ba686ad74c") },
      { from: word(edgeMessenger) },
      { to: word(edgeMessenger) },
      { from: nonEvm },
      { token: nonEvm },
      { recipient: nonEvm },
      { sender: nonEvm },
      { recipient: zeroHash },
      { recipient: word(base) },
      { sender: zeroHash },
      { sender: word(messenger) },
      { token: word(sender) },
      { source: 0 },
      { amount: 0n },
      { amount: 10_000_000_000_001n },
      { amount: maxFee },
      { maxFee: maxUint256 },
      { fee: maxFee + 1n },
      { fee: amount },
      { minimum: 0 },
      { minimum: 2000 },
      { executed: 0 },
      { executed: 1500 },
      { expiration: 0n },
    ])
      expect(() => decodeCctpMessage(packed(overrides))).toThrow();
    for (const malformed of [
      message + "00",
      message.slice(0, -2),
      message.slice(2),
      message.slice(0, -1) + "g",
      "0x",
    ]) {
      expect(() => buildCctpClaim({ ...claim, message: malformed })).toThrow();
    }
  });

  it("rejects malformed or duplicated signature envelopes before preparing a transaction", () => {
    for (const bad of [
      "",
      "PENDING",
      "0x",
      "0x" + first.slice(0, -1),
      "0x" + first + "00",
      "0x" + first.repeat(2),
      "0x" + first.repeat(33),
      "0x" + first.slice(0, -2) + "00",
      "0x" + first.slice(0, -2) + "1d",
      "0x" + "00".repeat(32) + first.slice(64),
      "0x" + first.slice(0, 64) + "00".repeat(32) + "1c",
      "0xgg" + first.slice(2),
    ])
      expect(() => buildCctpClaim({ ...claim, attestation: bad })).toThrow();
  });
});
