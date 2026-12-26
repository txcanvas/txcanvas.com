import { getAddress, parseUnits, type Address } from "viem";
import { buildAssetCall } from "./assets";
import { encodeCall } from "./calldata";
import { buildTransfer, parseAddress, type DraftChainId, type Transaction } from "./transaction";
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
  UNI: 18,
  AAVE: 18,
  wstETH: 18,
  USDT0: 6,
  USDzC: 6,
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
  UNI: token("UNI", "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984"),
  AAVE: token("AAVE", "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9"),
  wstETH: token("wstETH", "0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0"),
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
      token("UNI", "0x6fd9d7ad17242c41f7131d257212c54a0e816691"),
      token("AAVE", "0x76fb31fb4af56892a25e32cfc43de717950c9278"),
      token("wstETH", "0x1f32b1c2345538c0c6f582fcb022739c4a194ebb"),
      token("DAI", "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1"),
      token("USDT", "0x94b008aa00579c1307b0ef2c499ad98a8ce58e58"),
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
      token("UNI", "0xc3de830ea07524a0761646a6a4e4be0e114a3c83"),
      token("AAVE", "0x63706e401c06ac8513145b7687a14804d17f814b"),
      token("wstETH", "0xc1cba3fcea344f92d9239c08c0568f6f2f0ee452"),
      token("DAI", "0x50c5725949a6f0c72e6c4a641f24049a917db0cb"),
      token("USDT", "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2"),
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
      token("UNI", "0xfa7f8980b0f1e64a2062791cc3b0871572f1f7f0"),
      token("AAVE", "0xba5ddd1f9d7f570dc94a51479a000e3bce967196"),
      token("wstETH", "0x5979d7b546e38e414f7e9822514be443a4800529"),
      token("DAI", "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1"),
      token("USDT0", "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9"),
    ],
  },
  130: {
    name: "Unichain",
    routers: [{ name: "Uniswap V2", address: getAddress("0x284f11109359a7e1306c3e447ef14d38400063ff") }],
    tokens: [
      opWeth,
      token("USDC", "0x078d782b760474a361dda0af3839290b0ef57ad6"),
      token("LINK", "0xef66491eab4bbb582c57b14778afd8dfb70d8a1a"),
      token("UNI", "0x8f187aa05619a017077f5308904739877ce9ea21"),
      token("AAVE", "0x02a24c380da560e4032dc6671d8164cfbeeaae1e"),
      token("wstETH", "0xc02fe7317d4eb8753a02c35fe019786854a92001"),
      token("DAI", "0x20cab320a855b39f724131c69424240519573f81"),
      token("USDT", "0x588ce4f028d8e7b53b687865d6a67b3a54c75518"),
    ],
  },
  7777777: {
    name: "Zora",
    routers: [{ name: "Uniswap V2", address: getAddress("0xa00f34a632630efd15223b1968358ba4845beec7") }],
    tokens: [
      opWeth,
      token("USDzC", "0xcccccccc7021b32ebb4e8c08314bd62f7c653ec4"),
      token("LINK", "0x3662b6f73c5560229d1a98af6e59e6649d568374"),
    ],
  },
} as const satisfies Record<number, Market>;

export function isSwapChain(chainId: number): chainId is keyof typeof markets {
  return typeof chainId === "number" && Object.hasOwn(markets, chainId);
}

export function swapMarket(chainId: DraftChainId): Market & { defaultReceive: SwapSymbol } {
  if (!isSwapChain(chainId)) throw new Error("Choose a supported mainnet for swaps.");
  return { ...markets[chainId], defaultReceive: chainId === 7777777 ? "USDzC" : "USDC" };
}

// WETH9 credits the caller. Neither operation has a recipient, path, allowance or pool quote.
export function buildWethCall(input: {
  chainId: DraftChainId;
  action: "wrap" | "unwrap";
  amount: string;
}) {
  const market = swapMarket(input.chainId);
  if (input.action !== "wrap" && input.action !== "unwrap") throw new Error("Choose wrap or unwrap.");
  const weth = market.tokens.find((asset) => asset.symbol === "ETH")!.pathToken;
  const { value: amount } = buildTransfer({ recipient: weth, amount: input.amount });
  const wrap = input.action === "wrap";
  const signature = wrap ? "deposit()" : "withdraw(uint256)";
  const data = encodeCall(signature, wrap ? "[]" : JSON.stringify([String(amount)]));
  return { amount, signature, tx: { to: weth, value: wrap ? amount : 0n, data } };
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

// A V2 reserve is uint112. Ethereum UNI uses uint96 and treats its maximum as an unlimited allowance.
export function isSwapAmount(token: Token, value: unknown): value is bigint {
  const limit = token.pathToken === SWAP_TOKENS.UNI.pathToken ? (1n << 96n) - 1n : 1n << 112n;
  return typeof value === "bigint" && value > 0n && value < limit;
}

function swapUnits(raw: string, token: Token) {
  const { decimals } = token;
  const value = raw.trim();
  if (!/^\d{1,34}(\.\d+)?$/.test(value) || (value.split(".")[1]?.length ?? 0) > decimals) {
    throw new Error("Enter a positive amount with at most " + decimals + " decimal places.");
  }
  const units = parseUnits(value, decimals);
  if (!isSwapAmount(token, units)) throw new Error("Amount is outside the supported token or pool range.");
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
  const fallback = input.pay === "ETH" ? market.defaultReceive : "ETH";
  const receive = asset(input.receive === undefined ? fallback : input.receive);
  const via = input.via === undefined ? undefined : asset(input.via);
  const path = [pay.pathToken, ...(via ? [via.pathToken] : []), receive.pathToken];
  if (new Set(path).size !== path.length) throw new Error("Each token in a swap path must be different.");
  const amountIn = swapUnits(input.amount, pay);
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
  const amountOut = typeof output === "string" ? swapUnits(output, receive) : output;
  if (!isSwapAmount(receive, amountOut)) {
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
