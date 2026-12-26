import { buildSwapQuote, decodeCall, SWAP_ROUTERS, SWAP_TOKENS, type SwapInput } from "@txcanvas/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compareSwapQuotes, readSwapAllowance } from "./routes";

const recipient = "0x1111111111111111111111111111111111111111";
const owner = "0x2222222222222222222222222222222222222222";
const input: SwapInput = {
  chainId: 1,
  pay: "USDC",
  amount: "10",
  recipient,
  slippageBps: "25",
  deadlineMinutes: "3",
};
function mockSession() {
  const controller = new AbortController();
  const readContract = vi.fn<(address: string, data: string, signature: string) => Promise<unknown>>();
  return {
    controller,
    chainId: 1 as const,
    signal: controller.signal,
    offline: false,
    rpc: { readContract },
  };
}
afterEach(() => {
  vi.useRealTimers();
});

describe("swap reads", () => {
  it("compares exact bigint outputs and keeps the recipient out of both calls", async () => {
    const session = mockSession();
    const smaller = 100000000000000000n;
    session.rpc.readContract
      .mockResolvedValueOnce([10000000n, smaller])
      .mockResolvedValueOnce([10000000n, smaller + 1n]);
    const quotes = await compareSwapQuotes(session, input);
    expect(quotes.map((quote) => quote.router.name)).toEqual(["SushiSwap V2", "Uniswap V2"]);
    expect(quotes[0].amountOut).toBe(smaller + 1n);
    expect(session.rpc.readContract).toHaveBeenCalledTimes(2);
    for (const router of SWAP_ROUTERS) {
      expect(session.rpc.readContract).toHaveBeenCalledWith(
        router.address,
        expect.stringMatching(/^0xd06ca61f/),
        "getAmountsOut(uint256,address[]) view returns (uint256[])",
      );
    }
    expect(JSON.stringify(session.rpc.readContract.mock.calls)).not.toContain(recipient.slice(2));
  });

  it("accepts a single valid quote and rejects malformed replies without leaking provider text", async () => {
    const session = mockSession();
    session.rpc.readContract
      .mockRejectedValueOnce(new Error("RPC secret"))
      .mockResolvedValueOnce([10000000n, 1n]);
    const quotes = await compareSwapQuotes(session, input);
    expect(quotes).toHaveLength(1);
    expect(quotes[0].router.name).toBe("SushiSwap V2");
    for (const reply of [null, [1n, 1n], [10000000n, 0n], [10000000n, "1"], [10000000n, 1n, 2n]]) {
      session.rpc.readContract.mockResolvedValueOnce(reply).mockRejectedValueOnce(new Error("RPC secret"));
      await expect(compareSwapQuotes(session, input)).rejects.toThrow(/^No valid quotes/);
    }
  });

  it("rejects invalid input, offline, wrong network and closed sessions before reads", async () => {
    const session = mockSession();
    await expect(compareSwapQuotes(session, { ...input, amount: "-1" })).rejects.toThrow();
    await expect(compareSwapQuotes({ ...session, offline: true }, input)).rejects.toThrow();
    await expect(compareSwapQuotes({ ...session, chainId: 11155111 }, input)).rejects.toThrow();
    session.controller.abort();
    await expect(compareSwapQuotes(session, input)).rejects.toThrow();
    expect(session.rpc.readContract).not.toHaveBeenCalled();
  });

  it("rejects a response arriving after session close or after the quote window", async () => {
    vi.useFakeTimers();
    const session = mockSession();
    session.rpc.readContract.mockResolvedValue([10000000n, 1n]);
    const late = compareSwapQuotes(session, input);
    vi.advanceTimersByTime(60000);
    await expect(late).rejects.toThrow(/expired/);
    const closed = compareSwapQuotes(session, input);
    session.controller.abort();
    await expect(closed).rejects.toThrow(/session/);
  });

  it("checks the selected allowance only on request and rejects a non-integer reply", async () => {
    const session = mockSession();
    const quote = buildSwapQuote(input, "SushiSwap V2", 100n, Math.floor(Date.now() / 1000));
    session.rpc.readContract.mockResolvedValueOnce(10n).mockResolvedValueOnce("10");
    expect(await readSwapAllowance(session, quote, owner)).toBe(10n);
    const call = session.rpc.readContract.mock.calls[0];
    expect(call[0]).toBe(SWAP_TOKENS.USDC.pathToken);
    expect(decodeCall(call[1], call[2]).args).toEqual([owner, SWAP_ROUTERS[1].address]);
    await expect(readSwapAllowance(session, quote, owner)).rejects.toThrow(/allowance/);
  });
});

describe("multi-chain path comparison", () => {
  const base = { ...input, chainId: 8453, receive: "cbBTC", via: "ETH" } as const;

  it("compares direct and two-hop routes and keeps the selected output path and token precision", async () => {
    const session = { ...mockSession(), chainId: 8453 as const };
    session.rpc.readContract
      .mockResolvedValueOnce([10000000n, 20n])
      .mockResolvedValueOnce([10000000n, 21n])
      .mockResolvedValueOnce([10000000n, 3333333n, 25n])
      .mockResolvedValueOnce([10000000n, 4000000n, 26n]);
    const quotes = await compareSwapQuotes(session, base);
    expect(quotes.map((q) => q.amountOut)).toEqual([26n, 25n, 21n, 20n]);
    expect(quotes[0].router.name).toBe("SushiSwap V2");
    expect(quotes[1].router.name).toBe("Uniswap V2");
    expect(quotes[0].receive.decimals).toBe(8);
    expect(quotes[0].via?.symbol).toBe("ETH");
    expect(quotes[2].via).toBeUndefined();
    expect(session.rpc.readContract).toHaveBeenCalledTimes(4);
    for (const [index, [to, data, signature]] of session.rpc.readContract.mock.calls.entries()) {
      const quote = quotes[3 - index];
      expect(to).toBe(quote.tx.to);
      expect(decodeCall(data, signature).args).toEqual(["10000000", quote.path]);
    }
  });

  it("handles partial liquidity and rejects missing, invalid or oversized intermediate amounts", async () => {
    const session = { ...mockSession(), chainId: 8453 as const };
    for (const invalid of [
      [10000000n, 1n],
      [10000000n, 0n, 1n],
      [10000000n, 1n << 112n, 1n],
    ]) {
      session.rpc.readContract
        .mockResolvedValueOnce([10000000n, 4n])
        .mockRejectedValueOnce(new Error("No direct pool"))
        .mockResolvedValueOnce(invalid)
        .mockRejectedValueOnce(new Error("No route"));
      const quotes = await compareSwapQuotes(session, base);
      expect(quotes).toHaveLength(1);
      expect(quotes[0].via).toBeUndefined();
    }
    session.rpc.readContract
      .mockRejectedValueOnce(new Error("No direct pool"))
      .mockRejectedValueOnce(new Error("No direct pool"))
      .mockRejectedValueOnce(new Error("No route"))
      .mockResolvedValueOnce([10000000n, 5n, 1n]);
    expect((await compareSwapQuotes(session, base))[0].via?.symbol).toBe("ETH");
  });

  it("compares all four Ethereum candidates and skips unreadable paths", async () => {
    const session = mockSession();
    session.rpc.readContract
      .mockResolvedValueOnce([10000000n, 20n])
      .mockResolvedValueOnce([10000000n, 25n])
      .mockResolvedValueOnce([10000000n, 1n, 30n])
      .mockRejectedValueOnce(new Error("missing pool"));
    const quotes = await compareSwapQuotes(session, { ...input, receive: "LINK", via: "ETH" });
    expect(quotes.map((item) => item.amountOut)).toEqual([30n, 25n, 20n]);
    expect(quotes[0].router.name).toBe("Uniswap V2");
    expect(session.rpc.readContract).toHaveBeenCalledTimes(4);
  });

  it("never sends a mismatched or invalid request even when chains share a router address", async () => {
    const session = { ...mockSession(), chainId: 42161 as const };
    const quote = buildSwapQuote(base, "Uniswap V2", 100n, Math.floor(Date.now() / 1000));
    await expect(compareSwapQuotes(session, base)).rejects.toThrow(/session/);
    await expect(readSwapAllowance(session, quote, owner)).rejects.toThrow(/session/);
    await expect(compareSwapQuotes(session, { ...base, chainId: 42161, via: "OP" })).rejects.toThrow(
      /Arbitrum/,
    );
    expect(session.rpc.readContract).not.toHaveBeenCalled();
  });
});

describe("Katana and Metal L2 quoting", () => {
  it.each([
    [747474, "vbUSDC", "0x69cc349932ae18ed406eeb917d79b9b3033fb68e", "getAmountsOut(uint256,address[])"],
    [
      1750,
      "USDC.e",
      "0x3a63171dd9bebf4d07bc782fecc7eb0b890c2a45",
      "getAmountsOut(uint256,(address,address,bool)[])",
    ],
  ] as const)("uses only the matching router and ABI on %i", async (chainId, pay, address, signature) => {
    const session = { ...mockSession(), chainId };
    const trade = { ...input, chainId, pay };
    await expect(compareSwapQuotes({ ...session, offline: true }, trade)).rejects.toThrow(/session/);
    expect(session.rpc.readContract).not.toHaveBeenCalled();
    session.rpc.readContract.mockResolvedValueOnce([10000000n, 1n]).mockResolvedValueOnce(10000000n);
    const [quote] = await compareSwapQuotes(session, trade);
    const [target, data] = session.rpc.readContract.mock.calls[0];
    expect(target.toLowerCase()).toBe(address);
    expect(quote.tx.to).toBe(target);
    expect(decodeCall(data, signature).args).toEqual([
      "10000000",
      chainId === 1750 ? [[...quote.path, false]] : quote.path,
    ]);
    expect(await readSwapAllowance(session, quote, owner)).toBe(10000000n);
    const [token, call, abi] = session.rpc.readContract.mock.calls[1];
    expect(token).toBe(quote.path[0]);
    expect(decodeCall(call, abi).args).toEqual([owner, target]);
    expect(session.rpc.readContract).toHaveBeenCalledTimes(2);
  });
});

describe("Unichain and Zora quoting", () => {
  it("reads a two-hop USDzC quote and allowance only from Zora", async () => {
    const session = { ...mockSession(), chainId: 7777777 as const };
    const trade = { ...input, chainId: session.chainId, pay: "USDzC", via: "ETH", receive: "LINK" } as const;
    session.rpc.readContract
      .mockRejectedValueOnce(new Error("No direct pool"))
      .mockResolvedValueOnce([10000000n, 5678n, 1234n])
      .mockResolvedValueOnce(10000000n);
    const [quote] = await compareSwapQuotes(session, trade);
    expect(quote.path.map((token) => token.toLowerCase())).toEqual([
      "0xcccccccc7021b32ebb4e8c08314bd62f7c653ec4",
      "0x4200000000000000000000000000000000000006",
      "0x3662b6f73c5560229d1a98af6e59e6649d568374",
    ]);
    expect(quote.tx.to.toLowerCase()).toBe("0xa00f34a632630efd15223b1968358ba4845beec7");
    expect(await readSwapAllowance(session, quote, owner)).toBe(10000000n);
    expect(session.rpc.readContract.mock.calls[2][0]).toBe(quote.path[0]);
    await expect(readSwapAllowance({ ...session, chainId: 130 }, quote, owner)).rejects.toThrow(/session/);
    expect(session.rpc.readContract).toHaveBeenCalledTimes(3);
  });

  it("uses the Unichain router and prevents testnet or mismatched reads", async () => {
    const session = { ...mockSession(), chainId: 130 as const };
    session.rpc.readContract.mockResolvedValueOnce([10000000n, 111n]);
    const [quote] = await compareSwapQuotes(session, { ...input, chainId: 130, receive: "UNI" });
    expect(quote.tx.to.toLowerCase()).toBe("0x284f11109359a7e1306c3e447ef14d38400063ff");
    expect(quote.receive.pathToken.toLowerCase()).toBe("0x8f187aa05619a017077f5308904739877ce9ea21");
    for (const chainId of [1301, 999999999] as const) {
      await expect(compareSwapQuotes({ ...session, chainId }, { ...input, chainId })).rejects.toThrow(
        /session/,
      );
    }
    await expect(compareSwapQuotes(session, { ...input, chainId: 7777777 })).rejects.toThrow(/session/);
    expect(session.rpc.readContract).toHaveBeenCalledTimes(1);
  });

  it("discards an invalid intermediate Ethereum UNI amount even if the final quantity looks valid", async () => {
    const session = mockSession();
    session.rpc.readContract.mockResolvedValue([10000000n, 1n << 96n, 1n]);
    await expect(compareSwapQuotes(session, { ...input, via: "UNI" })).rejects.toThrow(/No valid quotes/);
  });
});

describe("World Chain and Mode RPC reads", () => {
  const world = { ...input, chainId: 480, receive: "WLD" } as const;
  const good = [3000000000000000000n, 1n << 96n, 0, 94500n];

  it("ranks fee tiers from QuoterV2 without exposing the recipient and approves only SwapRouter02", async () => {
    const session = { ...mockSession(), chainId: 480 as const };
    session.rpc.readContract
      .mockRejectedValueOnce(new Error("Pool unavailable"))
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce([1n, 1n << 96n, 3, 80000n])
      .mockResolvedValueOnce([0n, 1n << 96n, 3, 80000n])
      .mockResolvedValueOnce(0n);
    const quotes = await compareSwapQuotes(session, world);
    expect(quotes.map((item) => item.fee)).toEqual([500, 3000]);
    expect(session.rpc.readContract).toHaveBeenCalledTimes(4);
    for (const [to, data] of session.rpc.readContract.mock.calls) {
      expect(to.toLowerCase()).toBe("0x10158d43e6cc414dee1bd1eb0efc6a5cbcff244c");
      expect(data.startsWith("0xc6a5026a")).toBe(true);
      expect(data).not.toContain(recipient.slice(2));
    }
    await readSwapAllowance(session, quotes[0], owner);
    const [target, data, signature] = session.rpc.readContract.mock.calls[4];
    expect(target.toLowerCase()).toBe("0x79a02482a880bce3f13e09da970dc34db4cd24d1");
    expect(decodeCall(data, signature).args).toEqual([owner, quotes[0].router.address]);
  });

  it("rejects malformed responses and segregates unsupported and offline chains before network access", async () => {
    const session = { ...mockSession(), chainId: 480 as const };
    for (const chainId of [4801, 919] as const) {
      await expect(compareSwapQuotes({ ...session, chainId }, { ...world, chainId })).rejects.toThrow(
        /session/,
      );
    }
    await expect(compareSwapQuotes({ ...session, offline: true }, world)).rejects.toThrow(/session/);
    await expect(compareSwapQuotes(session, { ...world, via: "LINK" })).rejects.toThrow(/direct/);
    expect(session.rpc.readContract).not.toHaveBeenCalled();
    for (const result of [[1n], [1n, 0n, 3, 1n], [1n, 2n, -1, 1n], [1n, 2n, 0, 0n], ["1", 2n, 0, 1n]]) {
      session.rpc.readContract.mockResolvedValueOnce(result);
      await expect(compareSwapQuotes(session, { ...world, fee: 500 })).rejects.toThrow(/No valid quotes/);
    }
    expect(session.rpc.readContract).toHaveBeenCalledTimes(5);
  });

  it("only sends Mode route tuples to the matching Velodrome router", async () => {
    const session = { ...mockSession(), chainId: 34443 as const };
    session.rpc.readContract
      .mockResolvedValueOnce([10000000n, 100n])
      .mockResolvedValueOnce([10000000n, 1n, 50n]);
    const quotes = await compareSwapQuotes(session, { ...input, chainId: 34443, via: "MODE" });
    expect(quotes.map((q) => q.amountOut)).toEqual([100n, 50n]);
    for (const [to, , signature] of session.rpc.readContract.mock.calls) {
      expect(to.toLowerCase()).toBe("0x3a63171dd9bebf4d07bc782fecc7eb0b890c2a45");
      expect(signature).toBe("getAmountsOut(uint256,(address,address,bool)[]) view returns (uint256[])");
    }
  });
});

describe("Direct V3 swap reads", () => {
  it("sends V3 reads only to QuoterV2 and scopes allowances to the chain's SwapRouter02", async () => {
    for (const [chainId, quoter, router] of [
      [57073, "0x96b572d2d880cf2fa2563651bd23ade6f5516652", "0x177778f19e89dd1012bdbe603f144088a95c4b53"],
      [59144, "0x42be4d6527829fefa1493e1fb9f3676d2425c3c1", "0x3d4e44eb1374240ce5f1b871ab261cd16335b76a"],
      [288, "0x483fc90ddc7ac847d4a752055dcf73483b6d97fd", "0x759e8b0cb9d65291e258ae3e043258ae1dd0df16"],
      [1890, "0x5911cb3633e764939edc2d92b7e1ad375bb57649", "0xaa52bb8110fe38d0d2d2af0b85c3a3ee622ca455"],
      [43111, "0xcba55304013187d49d4012f4d7e4b63a04405cd5", "0x864ddc9b50b9a0df676d826c9b9ede9f8913a160"],
      [167000, "0x807f4e281b7a3b324825c64ca53c69f0b418de40", "0xdd489c75be1039ec7d843a6ac2fd658350b067cf"],
      [324, "0x8cb537fc92e26d8ebbb760e632c95484b6ea3e28", "0x99c56385dabce3e81d8499d0b8d0257abc07e8a3"],
    ] as const) {
      const session = { ...mockSession(), chainId };
      const trade = {
        ...input,
        chainId,
        pay: [167000, 43111, 1890, 288].includes(chainId) ? "USDC.e" : "USDC",
        protocol: "v3",
        fee: 500,
      } as const;
      const wrongChain = { ...session, chainId: 8453 as const };
      await expect(compareSwapQuotes(wrongChain, trade)).rejects.toThrow(/session/);
      expect(session.rpc.readContract).not.toHaveBeenCalled();
      session.rpc.readContract.mockResolvedValueOnce([1234n, 1n << 96n, 0, 80000n]).mockResolvedValueOnce(0n);
      const [quote] = await compareSwapQuotes(session, trade);
      expect(quote.tx.to.toLowerCase()).toBe(router);
      expect(quote.receive.symbol).toBe("WETH");
      await expect(readSwapAllowance(wrongChain, quote, owner)).rejects.toThrow(/session/);
      expect(await readSwapAllowance(session, quote, owner)).toBe(0n);
      expect(session.rpc.readContract).toHaveBeenCalledTimes(2);
      const [[target, data], [token, approval, signature]] = session.rpc.readContract.mock.calls;
      expect(target.toLowerCase()).toBe(quoter);
      expect(data.startsWith("0xc6a5026a")).toBe(true);
      expect(token).toBe(quote.pay.pathToken);
      expect(decodeCall(approval, signature).args).toEqual([owner, quote.tx.to]);
    }
  });

  it("isolates Ink's V2 and Velodrome reads even for the same pair", async () => {
    const session = { ...mockSession(), chainId: 57073 as const };
    const pair = { ...input, chainId: session.chainId, receive: "USDC.e" } as const;
    session.rpc.readContract.mockResolvedValue([10000000n, 9900000n]);
    const [uni] = await compareSwapQuotes(session, pair);
    const [velo] = await compareSwapQuotes(session, { ...pair, protocol: "velodrome", stable: true });
    expect(session.rpc.readContract).toHaveBeenCalledTimes(2);
    const [[first, data, signature], [second, route, tuple]] = session.rpc.readContract.mock.calls;
    expect(first).toBe(uni.tx.to);
    expect(second).toBe(velo.tx.to);
    expect(first).not.toBe(second);
    expect(decodeCall(data, signature).args).toEqual(["10000000", uni.path]);
    expect(decodeCall(route, tuple).args).toEqual(["10000000", [[...uni.path, true]]]);
  });
});

describe("additional V2 and V3 quotes", () => {
  it.each([
    [2818, "USDT0", "0x81606e6f8aad6c75c2f383ea595c2b9f8ce8ae3a"],
    [4663, "USDG", "0x89e5db8b5aa49aa85ac63f691524311aeb649eba"],
    [480, "USDC", "0x541ab7c31a119441ef3575f6973277de0ef460bd"],
  ] as const)("queries only the V2 deployment on chain %i", async (chainId, pay, target) => {
    const session = { ...mockSession(), chainId };
    session.rpc.readContract.mockResolvedValueOnce([10000000n, 230000n]);
    const [quote] = await compareSwapQuotes(session, { ...input, chainId, protocol: "v2", pay });
    expect(quote.tx.to.toLowerCase()).toBe(target);
    expect(quote.amountIn).toBe(10000000n);
    expect(quote.tx.value).toBe(0n);
    const calls = session.rpc.readContract.mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0][0].toLowerCase()).toBe(target);
    expect(calls[0][1].slice(0, 10)).toBe("0xd06ca61f");
    expect(calls[0][1]).not.toContain(recipient.slice(2));
  });

  it("keeps the Robinhood Chain V3 quoter separate from the USDG spender", async () => {
    const session = { ...mockSession(), chainId: 4663 as const };
    session.rpc.readContract.mockResolvedValueOnce([500n, 1n << 96n, 1, 70000n]);
    const [q] = await compareSwapQuotes(session, {
      ...input,
      chainId: 4663,
      protocol: "v3",
      pay: "USDG",
      fee: 500,
    });
    expect(session.rpc.readContract.mock.calls[0][0].toLowerCase()).toBe(
      "0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7",
    );
    expect(q.tx.to.toLowerCase()).toBe("0xcaf681a66d020601342297493863e78c959e5cb2");
    expect(decodeCall(q.approval!.data).args).toEqual([q.tx.to, "10000000"]);
  });
});

describe("Soneium and MegaETH swap reads", () => {
  it("uses the correct V2 and V3 deployments and preserves raw units at every hop", async () => {
    for (const [chainId, pay, amount, router, quoter, spender] of [
      [
        1868,
        "USDC.e",
        10000000n,
        "0x273f68c234fa55b550b40e563c4a488e0d334320",
        "0x3e6c707d0125226ff60f291b6bd1404634f00aba",
        "0x7e40db01736f88464e5f4e42394f3d5bbb6705b9",
      ],
      [
        4326,
        "USDm",
        10000000000000000000n,
        "0xb73055db2b3a3eae87a331dd88e4a80b43602690",
        "0x31db60c6a4c71909674094b404597762df424ae7",
        "0x48020de9208bafc183f5cad5118ffbe8f0f913f5",
      ],
    ] as const) {
      const session = { ...mockSession(), chainId };
      const trade = { ...input, chainId, pay, receive: "wstETH" } as const;
      session.rpc.readContract
        .mockRejectedValueOnce(new Error("Missing direct pair"))
        .mockResolvedValueOnce([amount, 1234n, 900n])
        .mockResolvedValueOnce([700n, 1n << 96n, 0, 80000n])
        .mockResolvedValueOnce(amount);
      const [v2] = await compareSwapQuotes(session, { ...trade, via: "ETH" });
      expect(v2.tx.to.toLowerCase()).toBe(router);
      expect(v2.amountIn).toBe(amount);
      expect(v2.amountOut).toBe(900n);
      expect(v2.via?.symbol).toBe("ETH");
      const [v3] = await compareSwapQuotes(session, { ...trade, protocol: "v3", fee: 500 });
      expect(v3.tx.to.toLowerCase()).toBe(spender);
      expect(v3.amountIn).toBe(amount);
      expect(await readSwapAllowance(session, v3, owner)).toBe(amount);
      const calls = session.rpc.readContract.mock.calls;
      expect(calls.map(([to]) => to.toLowerCase())).toEqual([
        router,
        router,
        quoter,
        v3.pay.pathToken.toLowerCase(),
      ]);
      expect(decodeCall(calls[3][1], calls[3][2]).args).toEqual([owner, v3.tx.to]);
      expect(calls[2][1].startsWith("0xc6a5026a")).toBe(true);
      expect(JSON.stringify(calls)).not.toContain(recipient.slice(2));
    }
  });

  it("rejects mismatched networks and testnets before quoting", async () => {
    const session = { ...mockSession(), chainId: 4326 as const };
    const trade = { ...input, pay: "ETH", chainId: 1868 } as const;
    await expect(compareSwapQuotes(session, trade)).rejects.toThrow(/session/);
    for (const chainId of [1946, 6343, 2910, 46630, 360, 11011, 312, 167013] as const) {
      await expect(compareSwapQuotes({ ...session, chainId }, { ...trade, chainId })).rejects.toThrow(
        /session/,
      );
    }
    expect(session.rpc.readContract).not.toHaveBeenCalled();
  });
});
