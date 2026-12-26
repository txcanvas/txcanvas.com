import { formatUnits, maxUint256, decodeFunctionData, erc20Abi, parseAbi } from "viem";
import { describe, expect, it } from "vitest";
import {
  BRIDGE_ROUTES,
  bridgeTokenPairs,
  buildBridgeDeposit,
  buildBridgeWithdrawal,
  opDeployments,
} from "./bridge";
import { decodeCall } from "./calldata";

const standard = parseAbi(["function bridgeERC20To(address,address,address,uint256,uint32,bytes)"]);
const l2Bridge = "0x4200000000000000000000000000000000000010";
const recipient = "0x1111111111111111111111111111111111111111";
const fields = { recipient, amount: "1.25", minGasLimit: "200000" };

describe("canonical token bridges", () => {
  for (const destination of ["optimism", "base", "unichain"] as const) {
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

  it("never offers an unlimited bridge approval", () => {
    const deposit = { ...fields, chainId: 1, destination: "base" } as const;
    const amount = formatUnits((1n << 96n) - 1n, 18);
    expect(() => buildBridgeDeposit({ ...deposit, token: "UNI", amount })).toThrow(/exact/);
    expect(() =>
      buildBridgeDeposit({ ...deposit, token: "AAVE", amount: formatUnits(maxUint256, 18) }),
    ).toThrow(/exact/);
  });

  it.each([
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
