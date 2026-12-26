import { describe, expect, it } from "vitest";
import { zeroHash } from "viem";
import {
  bridgeTransfer,
  historyLimit,
  historyRoutes,
  readBridgeHistory,
  recognizeBridgeSend,
  transferKey,
} from "./bridge-history";
import {
  BRIDGE_ROUTES,
  bridgeTokenPairs,
  buildBridgeDeposit,
  buildBridgeWithdrawal,
  isBridgeDepositSource,
  type BridgeDestination,
} from "./bridge";
import { buildStargateSend } from "./stargate";
import { buildOftSend } from "./oft";
import { buildCctpBurn } from "./cctp";
import { isProductionChain } from "./chains";

const recipient = "0x1111111111111111111111111111111111111111";
const hash = "0x" + "ab".repeat(32);
const sample = { kind: "ETH", source: 10, destination: 8453, hash, addedAt: 123 };
describe("bridge history", () => {
  it("only restores untrusted, minimal transaction identifiers", () => {
    const raw = {
      ...sample,
      hash: "0x" + "AB".repeat(32),
      destinationHash: hash,
      amount: 42,
      recipient,
      confirmed: true,
      auto: true,
      status: "delivered",
      bytes: "signed",
      url: "https://invalid.example/",
    };
    const valid = { ...sample, destinationHash: hash };
    expect(bridgeTransfer(raw)).toEqual(valid);
    expect(readBridgeHistory(JSON.stringify([null, {}, raw, sample, { ...sample, source: 42161 }]))).toEqual([
      valid,
      { ...sample, source: 42161 },
    ]);
    expect(transferKey(bridgeTransfer(raw))).toEqual("10-" + hash);
  });
  it("rejects bad or unsupported records", () => {
    for (const change of [
      { addedAt: 0 },
      { addedAt: NaN },
      { kind: "test" },
      { destination: 10 },
      { source: "10" },
      { source: 5371 },
      { hash: "0xabc" },
      { hash: zeroHash },
      { destinationHash: [] },
      { destinationHash: "0x" },
      { kind: "standard", source: 11155111 },
    ])
      expect(() => bridgeTransfer({ ...sample, ...change })).toThrow();
    for (const bad of ["x".repeat(32769), "{}", "{", JSON.stringify(Array(historyLimit + 1).fill(sample))])
      expect(() => readBridgeHistory(bad)).toThrow();
  });
  it("recognizes all configured direct sends but ignores approvals, unknown targets and trailing data", () => {
    const seen = new Set<string>();
    for (const route of historyRoutes) {
      const { kind, source, destination } = route;
      expect(isProductionChain(source)).toBe(isProductionChain(destination));
      expect(source).not.toBe(destination);
      const key = [kind, source, destination].join(":");
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      if (kind === "standard" || kind === "arbitrum") continue;
      const fields = {
        source,
        destination,
        recipient,
        refund: recipient,
        amount: "1",
        minimum: "1",
        nativeFeeWei: "1",
      };
      const burn = kind === "USDC" ? buildCctpBurn({ ...fields, maxFee: "0", fast: false }) : undefined;
      const tx = burn?.tx ?? (kind === "ETH" ? buildStargateSend(fields) : buildOftSend(fields)).tx;
      expect(recognizeBridgeSend(source, tx)).toEqual(route);
      expect(recognizeBridgeSend(source, { ...tx, data: (tx.data + "00") as `0x${string}` })).toBeUndefined();
      expect(recognizeBridgeSend(source, { ...tx, to: recipient })).toBeUndefined();
      if (burn) expect(recognizeBridgeSend(source, burn.approval)).toBeUndefined();
    }
  });
  it("recognizes both directions of each standard and Arbitrum bridge", () => {
    for (const route of historyRoutes) {
      const { kind, source, destination } = route;
      if (kind !== "standard" && kind !== "arbitrum") continue;
      const deposit = isBridgeDepositSource(source);
      const chain = deposit ? destination : source;
      for (const token of ["ETH", bridgeTokenPairs(chain)[0]?.symbol].filter(Boolean)) {
        const fields = {
          chainId: source,
          amount: "1",
          recipient: deposit && kind === "arbitrum" && token === "ETH" ? "" : recipient,
          token,
          minGasLimit: kind === "standard" ? "200000" : "",
        };
        const send = deposit
          ? buildBridgeDeposit({
              ...fields,
              destination: Object.entries(BRIDGE_ROUTES[source]).find(
                ([, r]) => r.chainId === chain,
              )![0] as BridgeDestination,
              retryable:
                token !== "ETH" && kind === "arbitrum"
                  ? { gasLimit: "200000", maxFeeGwei: "0.1", maxSubmissionCostWei: "1000000000000" }
                  : undefined,
            })
          : buildBridgeWithdrawal(fields);
        expect(recognizeBridgeSend(source, send.tx)).toEqual(route);
        if (send.approval) expect(recognizeBridgeSend(source, send.approval)).toBeUndefined();
      }
    }
  });
});
