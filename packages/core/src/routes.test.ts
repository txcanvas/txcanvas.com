import { describe, expect, it } from "vitest";
import { decodeCall } from "./calldata";
import {
  buildBridgeDeposit,
  buildSwapQuery,
  buildSwapQuote,
  checkSwapTime,
  SWAP_ROUTERS,
  SWAP_TOKENS,
  type SwapInput,
} from "./routes";

const recipient = "0x1111111111111111111111111111111111111111";
const input: SwapInput = {
  chainId: 1,
  pay: "ETH",
  amount: "0.125",
  recipient,
  slippageBps: "50",
  deadlineMinutes: "10",
};
const startedAt = 1_900_000_000;
const weth = SWAP_TOKENS.ETH.pathToken;
const usdc = SWAP_TOKENS.USDC.pathToken;

describe("Mainnet V2 swaps", () => {
  it("quotes the exact native input and routes through WETH, rounding the minimum up", () => {
    const query = buildSwapQuery(input);
    expect(query.data.slice(0, 10)).toBe("0xd06ca61f");
    expect(decodeCall(query.data, query.signature).args).toEqual(["125000000000000000", [weth, usdc]]);
    const quote = buildSwapQuote(input, "Uniswap V2", "200.000001", startedAt);
    expect(quote.minimumOut).toBe(199_000_001n);
    expect(quote.tx.value).toBe(125_000_000_000_000_000n);
    expect(quote.tx.to.toLowerCase()).toBe("0x7a250d5630b4cf539739df2c5dacb4c659f2488d");
    expect(quote.tx.data.slice(0, 10)).toBe("0x7ff36ab5");
    expect(quote.approval).toBeUndefined();
    expect(decodeCall(quote.tx.data, quote.signature).args).toEqual([
      "199000001", [weth, usdc], recipient, String(startedAt + 600),
    ]);
    expect(() => checkSwapTime(quote, startedAt + 59)).not.toThrow();
    expect(() => checkSwapTime(quote, startedAt + 60)).toThrow(/expired/);
    expect(() => checkSwapTime(quote, startedAt - 1)).toThrow(/expired/);
  });

  it("builds separate USDC approval and exact token input calls for the chosen router", () => {
    const quote = buildSwapQuote({ ...input, pay: "USDC" }, "SushiSwap V2", 999n, startedAt);
    expect(quote.tx.to.toLowerCase()).toBe("0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f");
    expect(quote.tx.value).toBe(0n);
    expect(quote.tx.data.slice(0, 10)).toBe("0x18cbafe5");
    expect(decodeCall(quote.tx.data, quote.signature).args).toEqual([
      "125000", "995", [usdc, weth], recipient, String(startedAt + 600),
    ]);
    expect(quote.approval).toMatchObject({ to: usdc, value: 0n });
    expect(decodeCall(quote.approval!.data).args).toEqual([SWAP_ROUTERS[1].address, "125000"]);
  });

  it("rejects invalid requests, unknown routes and impossible reserve sizes", () => {
    const invalid: Partial<SwapInput>[] = [
      { chainId: 11155111 }, { recipient: weth }, { recipient: "0x" + "0".repeat(40) },
      { amount: "0" }, { amount: "1e-2" }, { amount: "0.0000000000000000001" },
      { pay: "USDC", amount: "1.0000001" }, { slippageBps: "501" }, { slippageBps: "-1" },
      { deadlineMinutes: "1.5" }, { deadlineMinutes: "31" }, { deadlineMinutes: "0" },
    ];
    for (const patch of invalid) expect(() => buildSwapQuery({ ...input, ...patch })).toThrow();
    for (const output of [1n << 112n, 0n, -1n, "0.0000001"]) {
      expect(() => buildSwapQuote(input, "Uniswap V2", output, startedAt)).toThrow();
    }
    expect(() => buildSwapQuote(input, "untrusted" as never, 1n, startedAt)).toThrow(/router/);
  });
});

describe("Standard Bridge ETH deposits", () => {
  const fields = { amount: "0.000000000000000001", minGasLimit: "200000", recipient };
  const deployments = [
    [1, "optimism", 10, "0x99C9fc46f92E8a1c0deC1b1747d010903E884bE1"],
    [1, "base", 8453, "0x3154Cf16ccdb4C6d922629664174b904d80F2C35"],
    [11155111, "optimism", 11155420, "0xFBb0621E0B23b5478B630BD55a5f21f67730B0F1"],
    [11155111, "base", 84532, "0xfd0Bf71F60660E2f608ed56e1659C450eB113120"],
  ] as const;

  it("targets each network's L1 proxy and encodes the L2 recipient, minimum gas and empty data", () => {
    for (const [chainId, destination, expectedId, address] of deployments) {
      const { tx, route } = buildBridgeDeposit({ ...fields, chainId, destination });
      expect(route.chainId).toBe(expectedId);
      expect(tx.to.toLowerCase()).toBe(address.toLowerCase());
      expect(tx.value).toBe(1n);
      expect(decodeCall(tx.data, "bridgeETHTo(address,uint32,bytes)").args).toEqual([
        recipient, 200000, "0x",
      ]);
    }
  });

  it("rejects invalid gas, ETH, chain and system recipients", () => {
    const valid = { ...fields, chainId: 1, destination: "base" } as const;
    for (const patch of [
      { minGasLimit: "99999" }, { minGasLimit: "1000001" }, { amount: "0" },
      { recipient: "0x4200000000000000000000000000000000000010" },
      { recipient: "0x4200000000000000000000000000000000000007" },
      { recipient: deployments[1][3].toLowerCase() },
    ]) {
      expect(() => buildBridgeDeposit({ ...valid, ...patch })).toThrow();
    }
    expect(() => buildBridgeDeposit({ ...valid, chainId: 10 as never })).toThrow(/source/);
    expect(() => buildBridgeDeposit({ ...valid, destination: "bad" as never })).toThrow(/destination/);
  });
});
