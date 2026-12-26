import {
  encodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  getAddress,
  maxUint256,
  parseAbi,
  parseAbiParameters,
  type Address,
} from "viem";
import type { BridgeTokenPair } from "./bridge-deployments";
import { amountInUnits, parseAddress, type Transaction } from "./transaction";

// Ethereum <-> Arbitrum One only. These are the canonical router and standard
// ERC-20 gateway proxies, not the custom or WETH gateways. See docs/arbitrum-bridge.md.
export const arbGateways = Object.freeze({
  l1: getAddress("0xa3A7B6F88361F48403514059F1F16C8E78d60EeC"),
  l2: getAddress("0x09e9222E96E7B4AE2a407B98d48e330053351EEe"),
  l1Router: getAddress("0x72Ce9c846789fdB6fC1f34aC4AD25Dd9ef7031ef"),
  l2Router: getAddress("0x5288c571Fd7aD117beA99bF60FE0846C4E84F933"),
});

function pair(symbol: string, decimals: number, l1: Address, l2: Address): BridgeTokenPair {
  return Object.freeze({ symbol, l1Symbol: symbol, decimals, l1: getAddress(l1), l2: getAddress(l2) });
}

export const arbTokenPairs: readonly BridgeTokenPair[] = Object.freeze([
  pair("WBTC", 8, "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f"),
  pair(
    "AAVE",
    18,
    "0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9",
    "0xba5DdD1f9d7F570dc94a51479a000E3BCE967196",
  ),
  pair(
    "LINK",
    18,
    "0x514910771AF9Ca656af840dff83E8264EcF986CA",
    "0xf97f4df75117a78c1A5a0DBb814Af92458539FB4",
  ),
  pair("UNI", 18, "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984", "0xFa7F8980b0f1E64A2062791cc3b0871572f1F7f0"),
  pair("CRV", 18, "0xD533a949740bb3306d119CC777fa900bA034cd52", "0x11cDb42B0EB46D95f990BeDD4695A6e3fA034978"),
]);

const reserved = new Set(
  [
    ...Object.values(arbGateways),
    ...arbTokenPairs.flatMap(({ l1, l2 }) => [l1, l2]),
    // Inbox, Bridge, Outbox, ArbSys, custom and wrapped ETH gateways.
    "0x4Dbd4fc535Ac27206064B68FfCf827b0A60BAB3f",
    "0x8315177aB297bA92A06054cE80a67Ed4DBd7ed3a",
    "0x0B9857ae2D4A3DBe74ffE1d7DF045bb7F96E4840",
    "0x0000000000000000000000000000000000000064",
    "0xcEe284F754E854890e311e3280b767F80797180d",
    "0x096760F208390250649E3e8763348E783AEF5562",
    "0xd92023E9d9911199a6711321D1277285e6d4e2db",
    "0x6c411aD3E74De3E7Bd422b94A27770f5B86C623B",
  ].map((item) => item.toLowerCase()),
);

type TokenTransfer = { pair: BridgeTokenPair; amount: bigint; recipient: string };
export type ArbRetryableFees = {
  gasLimit: string;
  maxFeeGwei: string;
  maxSubmissionCostWei: string;
};

function validateTransfer(input: TokenTransfer) {
  const { pair, amount } = input;
  const token = arbTokenPairs.find((item) => item.symbol === pair.symbol);
  if (
    !token ||
    token.l1 !== parseAddress(pair.l1) ||
    token.l2 !== parseAddress(pair.l2) ||
    token.l1Symbol !== pair.l1Symbol ||
    token.decimals !== pair.decimals
  ) {
    throw new Error("Choose an approved Arbitrum One standard gateway token pair.");
  }
  // An exact allowance must never encode the token's unlimited approval sentinel.
  const unlimited = token.symbol === "UNI" ? (1n << 96n) - 1n : maxUint256;
  if (typeof amount !== "bigint" || amount <= 0n || amount >= unlimited) {
    throw new Error("Enter a positive token amount below the maximum allowance.");
  }
  const recipient = parseAddress(input.recipient);
  if (reserved.has(recipient.toLowerCase()))
    throw new Error("Choose a recipient outside the token and bridge contracts.");
  return { token, amount, recipient };
}

const depositAbi = parseAbi([
  "function outboundTransfer(address,address,uint256,uint256,uint256,bytes) payable returns (bytes)",
]);
const withdrawalAbi = parseAbi([
  "function outboundTransfer(address,address,uint256,bytes) payable returns (bytes)",
]);

export function buildArbTokenDeposit(input: TokenTransfer & { fees: ArbRetryableFees }): {
  tx: Transaction;
  approval: Transaction;
  maxCost: bigint;
} {
  const { token, amount, recipient } = validateTransfer(input);
  const { fees } = input;
  if (!fees) throw new Error("Provide the Arbitrum retryable ticket fee limits.");
  const gas = amountInUnits(fees.gasLimit, 0, "L2 gas limit");
  const gasPrice = amountInUnits(fees.maxFeeGwei, 9, "L2 fee cap");
  const submission = amountInUnits(fees.maxSubmissionCostWei, 0, "Maximum submission fee");
  if (gas < 21000n || gas >= 1n << 64n)
    throw new Error("Use a whole L2 gas limit between 21,000 and 18446744073709551615.");
  // The Inbox reserves 1 wei per gas for returning retryable estimation data.
  if (gasPrice <= 1n) throw new Error("The L2 fee cap must be greater than 1 wei per gas.");
  if (submission === 0n) throw new Error("The maximum submission fee must be positive.");
  const maxCost = gas * gasPrice + submission;
  if (maxCost > maxUint256) throw new Error("The retryable ticket cost exceeds uint256.");
  const data = encodeAbiParameters(parseAbiParameters("uint256, bytes"), [submission, "0x"]);
  return {
    tx: {
      to: arbGateways.l1Router,
      value: maxCost,
      data: encodeFunctionData({
        abi: depositAbi,
        functionName: "outboundTransfer",
        args: [token.l1, recipient, amount, gas, gasPrice, data],
      }),
    },
    approval: {
      to: token.l1,
      value: 0n,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: "approve",
        args: [arbGateways.l1, amount],
      }),
    },
    maxCost,
  };
}

export function buildArbTokenWithdrawal(input: TokenTransfer): Transaction {
  const { token, amount, recipient } = validateTransfer(input);
  return {
    to: arbGateways.l2Router,
    value: 0n,
    data: encodeFunctionData({
      abi: withdrawalAbi,
      functionName: "outboundTransfer",
      args: [token.l1, recipient, amount, "0x"],
    }),
  };
}
