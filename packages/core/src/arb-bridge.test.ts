import { describe, expect, it } from "vitest";
import {
  decodeAbiParameters,
  decodeFunctionData,
  erc20Abi,
  maxUint256,
  parseAbi,
  parseAbiParameters,
  zeroAddress,
} from "viem";
import { arbGateways, arbTokenPairs, buildArbTokenDeposit, buildArbTokenWithdrawal } from "./arb-bridge";
import { decodeCall } from "./calldata";

const recipient = "0x1111111111111111111111111111111111111111";
const fees = { gasLimit: "175000", maxFeeGwei: "0.012345678", maxSubmissionCostWei: "30000000000000" };
const amount = 9007199254740993n;
const input = { recipient, amount, fees, pair: arbTokenPairs[0] };
const abi = parseAbi([
  "function outboundTransfer(address,address,uint256,uint256,uint256,bytes) payable returns (bytes)",
  "function outboundTransfer(address,address,uint256,bytes) payable returns (bytes)",
]);

describe("Arbitrum One standard token gateway", () => {
  it("restricts drafts to explicit deployment pairs and token units", () => {
    expect(arbTokenPairs.map((token) => [token.symbol, token.decimals])).toEqual([
      ["WBTC", 8],
      ["AAVE", 18],
      ["LINK", 18],
      ["UNI", 18],
      ["CRV", 18],
    ]);
    expect(input.pair.l1.toLowerCase()).toBe("0x2260fac5e5542a773aa44fbcfedf7c193bc2c599");
    expect(input.pair.l2.toLowerCase()).toBe("0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f");
    for (const patch of [
      { decimals: 18 },
      { symbol: "DAI" },
      { l1Symbol: "USDC" },
      { l1: recipient },
      { l2: recipient },
    ] as const) {
      const pair = { ...input.pair, ...patch };
      expect(() => buildArbTokenDeposit({ ...input, pair })).toThrow();
      expect(() => buildArbTokenWithdrawal({ ...input, pair })).toThrow();
    }
  });

  it.each(arbTokenPairs)(
    "sends $symbol to the L1 router and approves only its exact gateway amount",
    (pair) => {
      const { tx, approval, maxCost } = buildArbTokenDeposit({ ...input, pair });
      expect(maxCost).toBe(175000n * 12345678n + 30000000000000n);
      expect(tx.value).toBe(maxCost);
      expect(tx.to.toLowerCase()).toBe("0x72ce9c846789fdb6fc1f34ac4ad25dd9ef7031ef");
      expect(approval.to).toBe(pair.l1);
      expect(approval.value).toBe(0n);
      const decoded = decodeFunctionData({ abi: erc20Abi, data: approval.data });
      expect(decoded.functionName).toBe("approve");
      expect(decoded.args).toEqual([arbGateways.l1, amount]);
      expect(arbGateways.l1.toLowerCase()).toBe("0xa3a7b6f88361f48403514059f1f16c8e78d60eec");
      expect(decodeCall(tx.data).signature).toBe(
        "outboundTransfer(address,address,uint256,uint256,uint256,bytes)",
      );
      const { args } = decodeFunctionData({ abi, data: tx.data });
      expect(args.slice(0, 5)).toEqual([pair.l1, recipient, amount, 175000n, 12345678n]);
      expect(decodeAbiParameters(parseAbiParameters("uint256,bytes"), args[5]!)).toEqual([
        30000000000000n,
        "0x",
      ]);
    },
  );

  it.each(arbTokenPairs)("withdraws $symbol by L1 token address with an empty hook and zero ETH", (pair) => {
    const tx = buildArbTokenWithdrawal({ ...input, pair });
    expect(tx.to.toLowerCase()).toBe("0x5288c571fd7ad117bea99bf60fe0846c4e84f933");
    expect(tx.value).toBe(0n);
    expect(decodeCall(tx.data).signature).toBe("outboundTransfer(address,address,uint256,bytes)");
    expect(decodeFunctionData({ abi, data: tx.data }).args).toEqual([pair.l1, recipient, amount, "0x"]);
  });

  it("does not permit reserved recipients, zero amounts or unlimited approvals", () => {
    for (const address of [zeroAddress, ...Object.values(arbGateways), input.pair.l1, input.pair.l2]) {
      expect(() => buildArbTokenWithdrawal({ ...input, recipient: address })).toThrow();
    }
    for (const amount of [0n, -1n, maxUint256, maxUint256 + 1n]) {
      expect(() => buildArbTokenDeposit({ ...input, amount })).toThrow();
    }
    const pair = arbTokenPairs.find((item) => item.symbol === "UNI")!;
    expect(() => buildArbTokenDeposit({ ...input, pair, amount: (1n << 96n) - 1n })).toThrow();
  });

  it("rejects estimation sentinels, malformed budgets, rounding and uint64 or uint256 overflow", () => {
    for (const patch of [
      { gasLimit: "1" },
      { gasLimit: "20999" },
      { gasLimit: "1e5" },
      { gasLimit: "31000.0" },
      { gasLimit: String(1n << 64n) },
      { maxFeeGwei: "0" },
      { maxFeeGwei: "0.000000001" },
      { maxFeeGwei: "0.0000000011" },
      { maxSubmissionCostWei: "0" },
      { maxSubmissionCostWei: "1.2" },
      { maxSubmissionCostWei: String(maxUint256) },
    ])
      expect(() => buildArbTokenDeposit({ ...input, fees: { ...fees, ...patch } })).toThrow();
  });
});
