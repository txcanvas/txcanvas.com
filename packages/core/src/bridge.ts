import { getAddress, maxUint256, toFunctionSelector, type Address } from "viem";
import { mainnet, sepolia } from "viem/chains";
import {
  arbGateways,
  buildArbTokenDeposit,
  buildArbTokenWithdrawal,
  type ArbRetryableFees,
} from "./arb-bridge";
import { encodeCall } from "./calldata";
import { buildAssetCall } from "./assets";
import { opDeployments, bridgeTokenPairs, standardDeposit, uint96Tokens } from "./bridge-deployments";
export { opDeployments, bridgeTokenPairs, type BridgeTokenPair } from "./bridge-deployments";
import { amountInUnits, parseAddress, type DraftChainId, type Transaction } from "./transaction";

// Sources and settlement steps for each deployment are listed in docs/bridge.md.
const standardBridge = getAddress("0x4200000000000000000000000000000000000010");
const arbSys = getAddress("0x0000000000000000000000000000000000000064");
// The deprecated overload still forwards to depositEth() on the Inbox.
const inboxSelectors = new Set<string>([
  toFunctionSelector("depositEth()"),
  toFunctionSelector("depositEth(uint256)"),
]);

export const BRIDGE_ROUTES = {
  [mainnet.id]: {
    optimism: standardDeposit(10, "OP Mainnet"),
    base: standardDeposit(8453, "Base"),
    unichain: standardDeposit(130, "Unichain"),
    zora: standardDeposit(7777777, "Zora"),
    worldchain: standardDeposit(480, "World Chain"),
    mode: standardDeposit(34443, "Mode Mainnet"),
    ink: standardDeposit(57073, "Ink"),
    metal: standardDeposit(1750, "Metal L2"),
    hemi: standardDeposit(43111, "Hemi"),
    boba: standardDeposit(288, "Boba Network"),
    settlus: standardDeposit(5371, "Settlus"),
    shape: standardDeposit(360, "Shape"),
    soneium: standardDeposit(1868, "Soneium"),
    arbitrum: {
      name: "Arbitrum One",
      chainId: 42161,
      protocol: "arbitrum",
      bridge: getAddress("0x4Dbd4fc535Ac27206064B68FfCf827b0A60BAB3f"),
    },
  },
  [sepolia.id]: {
    optimism: standardDeposit(11155420, "OP Sepolia"),
    base: standardDeposit(84532, "Base Sepolia"),
    unichain: standardDeposit(1301, "Unichain Sepolia"),
    zora: standardDeposit(999999999, "Zora Sepolia"),
    worldchain: standardDeposit(4801, "World Chain Sepolia"),
    mode: standardDeposit(919, "Mode Sepolia"),
    ink: standardDeposit(763373, "Ink Sepolia"),
    metal: standardDeposit(1740, "Metal L2 Testnet"),
    hemi: standardDeposit(743111, "Hemi Sepolia"),
    boba: standardDeposit(28882, "Boba Sepolia"),
    settlus: standardDeposit(5373, "Settlus Sepolia"),
    shape: standardDeposit(11011, "Shape Sepolia"),
    soneium: standardDeposit(1946, "Soneium Minato"),
    arbitrum: {
      name: "Arbitrum Sepolia",
      chainId: 421614,
      protocol: "arbitrum",
      bridge: getAddress("0xaAe29B0366299461418F5324a79Afc425BE5ae21"),
    },
  },
} as const;

export type BridgeDestination = keyof (typeof BRIDGE_ROUTES)[keyof typeof BRIDGE_ROUTES];
type Route = { name: string; chainId: DraftChainId; protocol: "standard" | "arbitrum"; bridge: Address };
type BridgeInput = {
  chainId: DraftChainId;
  amount: string;
  token?: string;
  retryable?: ArbRetryableFees;
  recipient: string;
  minGasLimit: string;
};

export function isBridgeDepositSource(chainId: number): chainId is keyof typeof BRIDGE_ROUTES {
  return chainId === mainnet.id || chainId === sepolia.id;
}

export function isArbitrumDeposit(chainId: DraftChainId, tx: Transaction): boolean {
  return (
    isBridgeDepositSource(chainId) &&
    tx.to.toLowerCase() === BRIDGE_ROUTES[chainId].arbitrum.bridge.toLowerCase() &&
    inboxSelectors.has(tx.data.slice(0, 10).toLowerCase())
  );
}

// Derive the only valid parent from the same table that selects the L1 deposit contract.
export function bridgeWithdrawalRoute(sourceId: number): Route | undefined {
  for (const chainId of [mainnet.id, sepolia.id] as const) {
    const source = Object.values(BRIDGE_ROUTES[chainId]).find((item) => item.chainId === sourceId);
    if (source) {
      return {
        chainId,
        name: chainId === mainnet.id ? "Ethereum Mainnet" : "Ethereum Sepolia",
        protocol: source.protocol,
        bridge: source.protocol === "arbitrum" ? arbSys : standardBridge,
      };
    }
  }
}

// The standard bridge cannot finalize ETH to itself or its messenger. Also prevent
// accidental transfers to the bridge infrastructure shown in either direction.
const reserved = new Set(
  [
    ...Object.values(BRIDGE_ROUTES).flatMap((routes) => Object.values(routes).map((route) => route.bridge)),
    ...Object.values(arbGateways),
    standardBridge,
    arbSys,
    "0x4200000000000000000000000000000000000007", // L2 messengers
    "0x4200000000000000000000000000000000000016", // L2 message passers
    ...Object.values(opDeployments).flatMap(({ portal, messenger, outputOracle }) => [
      portal,
      messenger,
      ...(outputOracle ? [outputOracle] : []),
    ]),
    // Arbitrum bridges and outboxes
    "0x8315177aB297bA92A06054cE80a67Ed4DBd7ed3a",
    "0x38f918D0E9F1b721EDaA41302E399fa1B79333a9",
    "0x0B9857ae2D4A3DBe74ffE1d7DF045bb7F96E4840",
    "0x65f07C7D521164a4d5DaC6eB8Fac8DA067A3B78F",
  ].map((address) => address.toLowerCase()),
);

function buildBridgeCall(input: BridgeInput, route: Route, deposit: boolean) {
  const symbol = input.token ?? "ETH";
  const selfDeposit = deposit && route.protocol === "arbitrum" && symbol === "ETH";
  const l2 = deposit ? route.chainId : input.chainId;
  const pair = bridgeTokenPairs(l2).find((asset) => asset.symbol === symbol);
  if (symbol !== "ETH" && !pair) throw new Error("Unsupported token for this bridge route.");
  const units = amountInUnits(input.amount, pair?.decimals ?? 18);
  if (units === 0n) throw new Error("Amount must be greater than zero.");
  // The max uint256 approval is conventionally unlimited. Several Ethereum governance tokens use uint96 allowances.
  if (
    pair &&
    (units === maxUint256 ||
      (uint96Tokens.some((symbol) => pair.l1Symbol === symbol) && units >= (1n << 96n) - 1n))
  ) {
    throw new Error("Choose a smaller amount to keep the bridge approval exact.");
  }
  const value = pair ? 0n : units;
  if (selfDeposit && input.recipient.trim()) {
    throw new Error("Arbitrum Inbox deposits do not accept a separate recipient.");
  }
  const recipient = selfDeposit ? undefined : parseAddress(input.recipient);
  if (
    recipient &&
    (reserved.has(recipient.toLowerCase()) ||
      bridgeTokenPairs(l2).some((p) => p.l1 === recipient || p.l2 === recipient))
  ) {
    throw new Error("Choose a recipient you control outside the bridge and messaging contracts.");
  }

  const arbToken = route.protocol === "arbitrum" && pair;
  if (input.retryable && !(arbToken && deposit))
    throw new Error("Only Arbitrum token deposits take retryable fees.");
  if (arbToken && recipient) {
    if (input.minGasLimit.trim()) throw new Error("This Arbitrum call has no minimum relay gas input.");
    const transfer = { pair: arbToken, recipient, amount: units };
    if (deposit && !input.retryable) throw new Error("Provide the Arbitrum retryable ticket fee limits.");
    const inbound =
      deposit && input.retryable ? buildArbTokenDeposit({ ...transfer, fees: input.retryable }) : undefined;
    const tx = inbound?.tx ?? buildArbTokenWithdrawal(transfer);
    return {
      route: { ...route, bridge: tx.to },
      recipient,
      minGasLimit: undefined,
      pair: arbToken,
      units,
      approval: inbound?.approval,
      tx,
      signature: deposit
        ? "outboundTransfer(address,address,uint256,uint256,uint256,bytes)"
        : "outboundTransfer(address,address,uint256,bytes)",
    };
  }
  let minGasLimit: number | undefined;
  let signature: string;
  const args: (string | number)[] = recipient ? [recipient] : [];
  let approval: Transaction | undefined;
  if (route.protocol === "standard") {
    const gas = input.minGasLimit.trim();
    if (!/^\d+$/.test(gas) || Number(gas) < 100000 || Number(gas) > 1000000) {
      throw new Error(
        "Minimum " + (deposit ? "L2" : "L1") + " gas must be a whole number from 100,000 to 1,000,000.",
      );
    }
    minGasLimit = Number(gas);
    if (pair && recipient) {
      signature = "bridgeERC20To(address,address,address,uint256,uint32,bytes)";
      const [local, remote] = deposit ? [pair.l1, pair.l2] : [pair.l2, pair.l1];
      args.unshift(local, remote);
      args.push(String(units));
      // L1 escrow uses transferFrom. On L2 the standard bridge burns its own mintable representation.
      if (deposit)
        approval = buildAssetCall({
          action: "approve",
          contract: local,
          spender: route.bridge,
          amount: String(units),
        }).tx;
    } else {
      signature = "bridgeETHTo(address,uint32,bytes)";
    }
    args.push(minGasLimit, "0x");
  } else {
    if (input.minGasLimit.trim()) throw new Error("This Arbitrum call has no minimum relay gas input.");
    signature = deposit ? "depositEth()" : "withdrawEth(address)";
  }
  const data = encodeCall(signature, JSON.stringify(args));
  return {
    route,
    recipient,
    minGasLimit,
    signature,
    pair,
    units,
    approval,
    tx: { to: route.bridge, value, data },
  };
}

export function buildBridgeDeposit(input: BridgeInput & { destination: BridgeDestination }) {
  if (!isBridgeDepositSource(input.chainId)) throw new Error("Unknown deposit source chain.");
  const routes = BRIDGE_ROUTES[input.chainId];
  if (!Object.hasOwn(routes, input.destination)) throw new Error("Choose a supported bridge destination.");
  return buildBridgeCall(input, routes[input.destination], true);
}

export function buildBridgeWithdrawal(input: BridgeInput) {
  const route = bridgeWithdrawalRoute(input.chainId);
  if (!route) throw new Error("Unknown withdrawal source chain.");
  return buildBridgeCall(input, route, false);
}
