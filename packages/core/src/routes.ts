import { getAddress, parseUnits } from "viem";
import { mainnet, sepolia } from "viem/chains";
import { buildAssetCall } from "./assets";
import { encodeCall } from "./calldata";
import { buildTransfer, parseAddress, type DraftChainId, type Transaction } from "./transaction";

// Deployment sources and the limits of each route are recorded in docs/routes.md.
export const SWAP_ROUTERS = [
  { name: "Uniswap V2", address: getAddress("0x7a250d5630b4cf539739df2c5dacb4c659f2488d") },
  { name: "SushiSwap V2", address: getAddress("0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f") },
] as const;
export const SWAP_TOKENS = {
  ETH: { symbol: "ETH", decimals: 18, pathToken: getAddress("0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2") },
  USDC: { symbol: "USDC", decimals: 6, pathToken: getAddress("0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48") },
} as const;

export type SwapRouter = (typeof SWAP_ROUTERS)[number]["name"];
export type SwapInput = {
  chainId: DraftChainId;
  pay: keyof typeof SWAP_TOKENS;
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
  if (input.chainId !== mainnet.id) throw new Error("Swap routes require Ethereum Mainnet.");
  if (input.pay !== "ETH" && input.pay !== "USDC") throw new Error("Choose ETH or USDC to pay.");
  const pay = SWAP_TOKENS[input.pay];
  const receive = SWAP_TOKENS[input.pay === "ETH" ? "USDC" : "ETH"];
  const amountIn = swapUnits(input.amount, pay.decimals);
  const recipient = parseAddress(input.recipient);
  const path = [pay.pathToken, receive.pathToken];
  if (path.includes(recipient) || SWAP_ROUTERS.some((router) => router.address === recipient)) {
    throw new Error("Enter a recipient you control. Check the token and router addresses.");
  }
  const slippageBps = integer(input.slippageBps, "Slippage", 0, 500);
  const minutes = integer(input.deadlineMinutes, "Deadline", 1, 30);
  const signature = "getAmountsOut(uint256,address[]) view returns (uint256[])";
  return {
    pay, receive, path, recipient, amountIn, slippageBps, minutes, signature,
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
  const router = SWAP_ROUTERS.find((item) => item.name === routerName);
  if (!router) throw new Error("Choose a supported swap router.");
  if (!Number.isSafeInteger(startedAt) || startedAt <= 0 || startedAt > Number.MAX_SAFE_INTEGER - 1800) {
    throw new Error("Invalid quote timestamp.");
  }
  const { pay, receive, amountIn, path, recipient, slippageBps, minutes } = buildSwapQuery(input);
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
    : "swapExactTokensForETH(uint256,uint256,address[],address,uint256)";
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
    router, pay, receive, amountIn, amountOut, minimumOut, recipient, slippageBps, signature,
    tx, approval, startedAt, expiresAt: startedAt + 60, deadline,
  };
}

export function checkSwapTime(quote: SwapQuote, now: number) {
  if (!Number.isSafeInteger(now) || now < quote.startedAt || now >= quote.expiresAt || now >= quote.deadline) {
    throw new Error("Quote expired. Get a fresh quote before opening Builder.");
  }
}

export const BRIDGE_ROUTES = {
  [mainnet.id]: {
    optimism: {
      name: "OP Mainnet",
      chainId: 10,
      bridge: getAddress("0x99c9fc46f92e8a1c0dec1b1747d010903e884be1"),
    },
    base: {
      name: "Base",
      chainId: 8453,
      bridge: getAddress("0x3154cf16ccdb4c6d922629664174b904d80f2c35"),
    },
  },
  [sepolia.id]: {
    optimism: {
      name: "OP Sepolia",
      chainId: 11155420,
      bridge: getAddress("0xfbb0621e0b23b5478b630bd55a5f21f67730b0f1"),
    },
    base: {
      name: "Base Sepolia",
      chainId: 84532,
      bridge: getAddress("0xfd0bf71f60660e2f608ed56e1659c450eb113120"),
    },
  },
} as const;
export type BridgeDestination = keyof (typeof BRIDGE_ROUTES)[DraftChainId];

export function buildBridgeDeposit(input: {
  chainId: DraftChainId;
  destination: BridgeDestination;
  recipient: string;
  amount: string;
  minGasLimit: string;
}) {
  if (input.chainId !== mainnet.id && input.chainId !== sepolia.id) throw new Error("Unknown source chain.");
  if (input.destination !== "optimism" && input.destination !== "base") {
    throw new Error("Choose OP or Base as the destination.");
  }
  const route = BRIDGE_ROUTES[input.chainId][input.destination];
  const recipient = parseAddress(input.recipient);
  // Reject the destination bridge and messenger, which cannot receive a finalized ETH deposit.
  if (
    recipient === route.bridge ||
    recipient === "0x4200000000000000000000000000000000000007" ||
    recipient === "0x4200000000000000000000000000000000000010"
  ) {
    throw new Error("Choose a recipient other than the bridge or messenger.");
  }
  const minGasLimit = integer(input.minGasLimit, "Minimum L2 gas", 100_000, 1_000_000);
  const { value } = buildTransfer({ recipient, amount: input.amount });
  const signature = "bridgeETHTo(address,uint32,bytes)";
  const data = encodeCall(signature, JSON.stringify([recipient, minGasLimit, "0x"]));
  return { route, recipient, minGasLimit, signature, tx: { to: route.bridge, value, data } };
}
