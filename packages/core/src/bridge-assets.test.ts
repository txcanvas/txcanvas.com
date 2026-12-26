import { formatUnits, maxUint256, decodeFunctionData, erc20Abi, parseAbi } from "viem";
import { describe, expect, it } from "vitest";
import {
  BRIDGE_ROUTES,
  bridgeTokenPairs,
  buildBridgeDeposit,
  buildBridgeWithdrawal,
  opDeployments,
} from "./bridge";
import { arbGateways } from "./arb-bridge";
import { decodeCall } from "./calldata";

const standard = parseAbi(["function bridgeERC20To(address,address,address,uint256,uint32,bytes)"]);
const l2Bridge = "0x4200000000000000000000000000000000000010";
const recipient = "0x1111111111111111111111111111111111111111";
const fields = { recipient, amount: "1.25", minGasLimit: "200000" };

describe("canonical token bridges", () => {
  for (const destination of [
    "optimism",
    "base",
    "unichain",
    "zora",
    "worldchain",
    "mode",
    "ink",
    "soneium",
    "metal",
    "hemi",
  ] as const) {
    const route = BRIDGE_ROUTES[1][destination];
    it.each(bridgeTokenPairs(route.chainId))(route.name + " round trips $symbol in raw units", (pair) => {
      const token = pair.symbol;
      const deposit = buildBridgeDeposit({ ...fields, destination, chainId: 1, token });
      const units = 125n * 10n ** BigInt(pair.decimals - 2);
      expect(deposit.tx.value).toBe(0n);
      expect(deposit.tx.to).toBe(route.bridge);
      expect(deposit.units).toBe(units);
      expect(deposit.approval).toMatchObject({ to: pair.l1, value: 0n });
      expect(decodeFunctionData({ abi: erc20Abi, data: deposit.approval!.data })).toEqual({
        functionName: "approve",
        args: [route.bridge, units],
      });
      expect(decodeFunctionData({ abi: standard, data: deposit.tx.data }).args).toEqual([
        pair.l1,
        pair.l2,
        recipient,
        units,
        200000,
        "0x",
      ]);
      const withdrawal = buildBridgeWithdrawal({ ...fields, chainId: route.chainId, token });
      expect(withdrawal.approval).toBeUndefined();
      expect(withdrawal.tx).toMatchObject({ to: l2Bridge, value: 0n });
      expect(decodeCall(withdrawal.tx.data).signature).toBe(withdrawal.signature);
      expect(decodeFunctionData({ abi: standard, data: withdrawal.tx.data }).args).toEqual([
        pair.l2,
        pair.l1,
        recipient,
        units,
        200000,
        "0x",
      ]);
    });
  }

  it("pins each of the 407 Ethereum pairs to unique assets per L2", () => {
    const routes = Object.values(BRIDGE_ROUTES[1]);
    let count = 0;
    for (const route of routes) {
      const pairs = bridgeTokenPairs(route.chainId);
      count += pairs.length;
      for (const field of ["symbol", "l1", "l2"] as const)
        expect(new Set(pairs.map((token) => token[field].toLowerCase())).size).toBe(pairs.length);
    }
    expect(count).toBe(407);
    expect(bridgeTokenPairs(743111)).toHaveLength(0);
  });

  it("does not mistake native USDC for a bridged asset, round a fractional unit or reuse a token across chains", () => {
    const request = { ...fields, chainId: 1, destination: "base", token: "USDbC" } as const;
    const result = buildBridgeDeposit(request);
    expect(result.pair?.l2.toLowerCase()).toBe("0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca");
    expect(result.pair?.l1Symbol).toBe("USDC");
    expect(result.units).toBe(1250000n);
    for (const change of [
      { amount: "0.0000001" },
      { amount: "0" },
      { token: "USDC" },
      { recipient: result.pair!.l2 },
      { chainId: 11155111 },
      { destination: "arbitrum" },
      { destination: "optimism" },
      { destination: "zora" },
    ] as const)
      expect(() => buildBridgeDeposit({ ...request, ...change })).toThrow();
    expect(() => buildBridgeWithdrawal({ ...fields, chainId: 10, token: "DAI" })).toThrow(/Unsupported/);
  });

  it("keeps Base TEL in hundredths and the legacy OP token separate from USDT0", () => {
    const tel = { ...fields, destination: "base", chainId: 1, token: "TEL" } as const;
    const preview = buildBridgeDeposit(tel);
    expect(preview.units).toBe(125n);
    expect(preview.pair?.l2.toLowerCase()).toBe("0x09be1692ca16e06f536f0038ff11d1da8524adb1");
    expect(() => buildBridgeDeposit({ ...tel, amount: "1.251" })).toThrow();
    const op = { ...fields, destination: "optimism", chainId: 1, token: "USDT" } as const;
    expect(buildBridgeDeposit(op).pair?.l2.toLowerCase()).toBe("0x94b008aa00579c1307b0ef2c499ad98a8ce58e58");
    expect(() => buildBridgeDeposit({ ...op, token: "USDT0" })).toThrow();
  });

  it("never offers an unlimited bridge approval", () => {
    const deposit = { ...fields, chainId: 1, destination: "base" } as const;
    const amount = formatUnits((1n << 96n) - 1n, 18);
    expect(() => buildBridgeDeposit({ ...deposit, token: "UNI", amount })).toThrow(/exact/);
    expect(() => buildBridgeDeposit({ ...deposit, token: "COMP", amount })).toThrow(/exact/);
    expect(() =>
      buildBridgeDeposit({ ...deposit, token: "AAVE", amount: formatUnits(maxUint256, 18) }),
    ).toThrow(/exact/);
  });

  it("keeps Arbitrum token fees apart from native transfers and gateway approval", () => {
    const retryable = { gasLimit: "200000", maxFeeGwei: "0.1", maxSubmissionCostWei: "1000000000000" };
    const request = {
      chainId: 1,
      destination: "arbitrum",
      recipient,
      amount: "0.01",
      minGasLimit: "",
      token: "WBTC",
      retryable,
    } as const;
    const draft = buildBridgeDeposit(request);
    expect(draft.tx.to).toBe(arbGateways.l1Router);
    expect(draft.tx.value).toBe(21000000000000n);
    expect(decodeCall(draft.approval!.data).args).toEqual([arbGateways.l1, "1000000"]);
    expect(decodeCall(draft.tx.data).signature).toBe(draft.signature);
    const withdraw = {
      chainId: 42161,
      recipient,
      amount: "0.00000001",
      minGasLimit: "",
      token: "WBTC",
    } as const;
    const outbound = buildBridgeWithdrawal(withdraw);
    expect(outbound.tx).toMatchObject({ value: 0n, to: arbGateways.l2Router });
    expect(outbound.approval).toBeUndefined();
    expect(decodeCall(outbound.tx.data).args).toEqual([draft.pair!.l1, recipient, "1", "0x"]);
    for (const change of [
      { chainId: 11155111 },
      { recipient: arbGateways.l2 },
      { minGasLimit: "200000" },
      { retryable: undefined },
      { destination: "mode" },
      { token: "ETH", recipient: "" },
    ] as const) {
      expect(() => buildBridgeDeposit({ ...request, ...change })).toThrow();
    }
    expect(() => buildBridgeWithdrawal({ ...withdraw, retryable })).toThrow(/retryable/);
  });

  it.each([
    [1, "boba", 288, "0xdc1664458d2f0b6090bea60a8793a4e66c2f1c00"],
    [11155111, "boba", 28882, "0x244d7b81ee3949788da5f1178d911e83ba24e157"],
    [1, "hemi", 43111, "0x5eaa10f99e7e6d177ef9f74e519e319aa49f191e"],
    [11155111, "hemi", 743111, "0xc94b1bee63a3e101fe5f71c80f912b4f4b055925"],
    [1, "metal", 1750, "0x6d0f65d59b55b0fec5d2d15365154dcadc140bf3"],
    [11155111, "metal", 1740, "0x21530aadf4dcfb9c477171400e40d4ef615868be"],
    [1, "settlus", 5371, "0xfd4918e51d1e5aa2195c42654cf769b152c9d9c0"],
    [11155111, "settlus", 5373, "0x1fe9c3b11ed334fc049ae9a92ec290aa69c39267"],
    [1, "shape", 360, "0x62edd5f4930ea92dca3fb81689bdd9b9d076b57b"],
    [11155111, "shape", 11011, "0x341ab1dafdfb73b3d6d075ef10b29e3cacb2a653"],
    [1, "soneium", 1868, "0xeb9bf100225c214efc3e7c651ebbadcf85177607"],
    [11155111, "soneium", 1946, "0x5f5a404a5edabcdd80db05e8e54a78c9ebf000c2"],
    [1, "ink", 57073, "0x88ff1e5b602916615391f55854588efcbb7663f0"],
    [11155111, "ink", 763373, "0x33f60714bbd74d62b66d79213c348614de51901c"],
    [1, "worldchain", 480, "0x470458c91978d2d929704489ad730dc3e3001113"],
    [1, "mode", 34443, "0x735adbbe72226bd52e818e7181953f42e3b0ff21"],
    [11155111, "worldchain", 4801, "0xd7df54b3989855eb66497301a4aaec33dbb3f8de"],
    [11155111, "mode", 919, "0xbc5c679879b2965296756cd959c3c739769995e2"],
    [1, "unichain", 130, "0x81014f44b0a345033bb2b3b21c7a1a308b35feea"],
    [1, "zora", 7777777, "0x3e2ea9b92b7e48a52296fd261dc26fd995284631"],
    [11155111, "unichain", 1301, "0xea58fca6849d79ead1f26608855c2d6407d54ce2"],
    [11155111, "zora", 999999999, "0x5376f1d543dcbb5bd416c56c189e4cb7399fcccb"],
  ] as const)(
    "pairs parent %i and %s with its canonical L1 contracts",
    (chainId, destination, l2, target) => {
      const deposit = buildBridgeDeposit({ ...fields, chainId, destination });
      expect(deposit.tx.to.toLowerCase()).toBe(target);
      expect(deposit.route.chainId).toBe(l2);
      const withdrawal = buildBridgeWithdrawal({ ...fields, chainId: l2 });
      expect(withdrawal.route.chainId).toBe(chainId);
      expect(withdrawal.tx.to).toBe(l2Bridge);
      expect(withdrawal.tx.data).toBe(deposit.tx.data);
      expect(() =>
        buildBridgeWithdrawal({ ...fields, chainId: l2, recipient: opDeployments[l2]!.portal }),
      ).toThrow(/recipient/);
    },
  );
});
