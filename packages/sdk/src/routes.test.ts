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
      .mockResolvedValueOnce([10000000n, 3333333n, 25n]);
    const quotes = await compareSwapQuotes(session, base);
    expect(quotes.map((q) => q.amountOut)).toEqual([25n, 20n]);
    expect(quotes[0].receive.decimals).toBe(8);
    expect(quotes[0].via?.symbol).toBe("ETH");
    expect(quotes[1].via).toBeUndefined();
    expect(session.rpc.readContract).toHaveBeenCalledTimes(2);
    for (const [index, [to, data, signature]] of session.rpc.readContract.mock.calls.entries()) {
      const quote = quotes[1 - index];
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
      session.rpc.readContract.mockResolvedValueOnce([10000000n, 4n]).mockResolvedValueOnce(invalid);
      const quotes = await compareSwapQuotes(session, base);
      expect(quotes).toHaveLength(1);
      expect(quotes[0].via).toBeUndefined();
    }
    session.rpc.readContract.mockRejectedValueOnce(new Error()).mockResolvedValueOnce([10000000n, 5n, 1n]);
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
      await expect(compareSwapQuotes({ ...session, chainId }, { ...input, chainId })).rejects.toThrow(/session/);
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
