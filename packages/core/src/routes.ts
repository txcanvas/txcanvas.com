import { getAddress, parseUnits, type Address } from "viem";
import { buildAssetCall } from "./assets";
import { encodeCall } from "./calldata";
import { parseAddress, type DraftChainId, type Transaction } from "./transaction";
export * from "./bridge";

// Only verified deployments are accepted. See docs/routes.md for the per-chain sources.
export const SWAP_ROUTERS = [
  { name: "Uniswap V2", address: getAddress("0x7a250d5630b4cf539739df2c5dacb4c659f2488d") },
  { name: "SushiSwap V2", address: getAddress("0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f") },
] as const;

const decimals = {
  ETH: 18,
  USDC: 6,
  LINK: 18,
  WBTC: 8,
  cbBTC: 8,
  EURC: 6,
  USDT: 6,
  DAI: 18,
  OP: 18,
  ARB: 18,
} as const;
export type SwapSymbol = keyof typeof decimals;
export type SwapRouter = (typeof SWAP_ROUTERS)[number]["name"];
type Token = { symbol: SwapSymbol; decimals: number; pathToken: Address };
type Market = {
  name: string;
  routers: readonly { name: SwapRouter; address: Address }[];
  tokens: readonly Token[];
};

// ETH is native at the endpoints. In a V2 path its address always refers to WETH.
function token(symbol: SwapSymbol, address: Address): Token {
  return { symbol, decimals: decimals[symbol], pathToken: getAddress(address) };
}

const cbBTC = token("cbBTC", "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf");
const opWeth = token("ETH", "0x4200000000000000000000000000000000000006");
const baseAndArbitrumRouter = getAddress("0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24");

// Retain the Ethereum-only constants for existing callers.
export const SWAP_TOKENS = {
  ETH: token("ETH", "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2"),
  USDC: token("USDC", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"),
  LINK: token("LINK", "0x514910771af9ca656af840dff83e8264ecf986ca"),
  WBTC: token("WBTC", "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599"),
  cbBTC,
  EURC: token("EURC", "0x1abaea1f7c830bd89acc67ec4af516284b1bc33c"),
  USDT: token("USDT", "0xdac17f958d2ee523a2206206994597c13d831ec7"),
  DAI: token("DAI", "0x6b175474e89094c44da98b954eedeac495271d0f"),
} as const;

const markets = {
  1: { name: "Ethereum Mainnet", routers: SWAP_ROUTERS, tokens: Object.values(SWAP_TOKENS) },
  10: {
    name: "OP Mainnet",
    routers: [{ name: "Uniswap V2", address: getAddress("0x4a7b5da61326a6379179b40d00f57e5bbdc962c2") }],
    tokens: [
      opWeth,
      token("USDC", "0x0b2c639c533813f4aa9d7837caf62653d097ff85"),
      token("LINK", "0x350a791bfc2c21f9ed5d10980dad2e2638ffa7f6"),
      token("WBTC", "0x68f180fcce6836688e9084f035309e29bf0a2095"),
      token("OP", "0x4200000000000000000000000000000000000042"),
    ],
  },
  8453: {
    name: "Base",
    routers: [{ name: "Uniswap V2", address: baseAndArbitrumRouter }],
    tokens: [
      opWeth,
      token("USDC", "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"),
      token("LINK", "0x88fb150bdc53a65fe94dea0c9ba0a6daf8c6e196"),
      cbBTC,
      token("EURC", "0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42"),
    ],
  },
  42161: {
    name: "Arbitrum One",
    routers: [{ name: "Uniswap V2", address: baseAndArbitrumRouter }],
    tokens: [
      token("ETH", "0x82af49447d8a07e3bd95bd0d56f35241523fbab1"),
      token("USDC", "0xaf88d065e77c8cc2239327c5edb3a432268e5831"),
      token("LINK", "0xf97f4df75117a78c1a5a0dbb814af92458539fb4"),
      token("WBTC", "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f"),
      cbBTC,
      token("ARB", "0x912ce59144191c1204e64559fe8253a0e49e6548"),
    ],
  },
} as const satisfies Record<number, Market>;

export function isSwapChain(chainId: number): chainId is keyof typeof markets {
  return typeof chainId === "number" && Object.hasOwn(markets, chainId);
}

export function swapMarket(chainId: DraftChainId): Market {
  if (!isSwapChain(chainId)) throw new Error("Choose a supported mainnet for swaps.");
  return markets[chainId];
}

export type SwapInput = {
  chainId: DraftChainId;
  pay: SwapSymbol;
  receive?: SwapSymbol;
  via?: SwapSymbol;
  amount: string;
  recipient: string;
  slippageBps: string;
  deadlineMinutes: string;
};

function integer(text: string, label: string, min: number, max: number) {
  const value = text.trim();
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error(label + " must be a whole number from " + min + " to " + max + ".");
  }
  return Number(value);
}

// V2 pairs store each reserve in a uint112.
const reserveLimit = (1n << 112n) - 1n;
function swapUnits(raw: string, decimals: number) {
  const value = raw.trim();
  if (!/^\d{1,34}(\.\d+)?$/.test(value) || (value.split(".")[1]?.length ?? 0) > decimals) {
    throw new Error("Enter a positive amount with at most " + decimals + " decimal places.");
  }
  const units = parseUnits(value, decimals);
  if (units === 0n || units > reserveLimit) throw new Error("Amount is outside the V2 pool range.");
  return units;
}

export function buildSwapQuery(input: SwapInput) {
  const market = swapMarket(input.chainId);
  function asset(symbol: SwapSymbol) {
    const selected = market.tokens.find((item) => item.symbol === symbol);
    if (!selected) throw new Error("Choose a supported asset on " + market.name + ".");
    return selected;
  }
  const pay = asset(input.pay);
  const receive = asset(input.receive === undefined ? (input.pay === "ETH" ? "USDC" : "ETH") : input.receive);
  const via = input.via === undefined ? undefined : asset(input.via);
  const path = [pay.pathToken, ...(via ? [via.pathToken] : []), receive.pathToken];
  if (new Set(path).size !== path.length) throw new Error("Each token in a swap path must be different.");
  const amountIn = swapUnits(input.amount, pay.decimals);
  const recipient = parseAddress(input.recipient);
  if (
    market.tokens.some((item) => item.pathToken === recipient) ||
    market.routers.some((router) => router.address === recipient)
  ) {
    throw new Error("Enter a recipient you control. Check the token and router addresses.");
  }
  const slippageBps = integer(input.slippageBps, "Slippage", 0, 500);
  const minutes = integer(input.deadlineMinutes, "Deadline", 1, 30);
  const signature = "getAmountsOut(uint256,address[]) view returns (uint256[])";
  return {
    pay,
    receive,
    via,
    path,
    recipient,
    amountIn,
    slippageBps,
    minutes,
    signature,
    data: encodeCall(signature, JSON.stringify([String(amountIn), path])),
  };
}

export type SwapQuote = ReturnType<typeof buildSwapQuote>;

/** Times are Unix seconds. Age starts at request time, including time spent waiting for the RPC. */
export function buildSwapQuote(
  input: SwapInput,
  routerName: SwapRouter,
  output: bigint | string,
  startedAt: number,
) {
  const router = swapMarket(input.chainId).routers.find((item) => item.name === routerName);
  if (!router) throw new Error("Choose a supported swap router.");
  if (!Number.isSafeInteger(startedAt) || startedAt <= 0 || startedAt > Number.MAX_SAFE_INTEGER - 1800) {
    throw new Error("Invalid quote timestamp.");
  }
  const { pay, receive, via, amountIn, path, recipient, slippageBps, minutes } = buildSwapQuery(input);
  // Local quotes use decimal amounts. A provider must supply raw bigint units.
  const amountOut = typeof output === "string" ? swapUnits(output, receive.decimals) : output;
  if (typeof amountOut !== "bigint" || amountOut <= 0n || amountOut > reserveLimit) {
    throw new Error("Invalid output amount.");
  }
  // Round the allowed loss down to avoid weakening the requested protection by one base unit.
  const minimumOut = amountOut - (amountOut * BigInt(slippageBps)) / 10_000n;
  const deadline = startedAt + minutes * 60;
  const native = pay.symbol === "ETH";
  const signature = native
    ? "swapExactETHForTokens(uint256,address[],address,uint256)"
    : receive.symbol === "ETH"
      ? "swapExactTokensForETH(uint256,uint256,address[],address,uint256)"
      : "swapExactTokensForTokens(uint256,uint256,address[],address,uint256)";
  const args = [String(minimumOut), path, recipient, deadline];
  if (!native) args.unshift(String(amountIn));
  const tx: Transaction = {
    to: router.address,
    value: native ? amountIn : 0n,
    data: encodeCall(signature, JSON.stringify(args)),
  };
  const approval = native
    ? undefined
    : buildAssetCall({
        action: "approve",
        contract: pay.pathToken,
        spender: router.address,
        amount: String(amountIn),
      }).tx;
  return {
    chainId: input.chainId,
    router,
    pay,
    receive,
    via,
    path,
    amountIn,
    amountOut,
    minimumOut,
    recipient,
    slippageBps,
    signature,
    tx,
    approval,
    startedAt,
    expiresAt: startedAt + 60,
    deadline,
  };
}

export function checkSwapTime(quote: SwapQuote, now: number) {
  if (
    !Number.isSafeInteger(now) ||
    now < quote.startedAt ||
    now >= quote.expiresAt ||
    now >= quote.deadline
  ) {
    throw new Error("Quote expired. Get a fresh quote before opening Builder.");
  }
}
