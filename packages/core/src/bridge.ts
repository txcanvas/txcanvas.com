import { getAddress, toFunctionSelector, type Address } from "viem";
import { mainnet, sepolia } from "viem/chains";
import { encodeCall } from "./calldata";
import { buildTransfer, parseAddress, type DraftChainId, type Transaction } from "./transaction";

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
    optimism: {
      name: "OP Mainnet",
      chainId: 10,
      protocol: "standard",
      bridge: getAddress("0x99c9fc46f92e8a1c0dec1b1747d010903e884be1"),
    },
    base: {
      name: "Base",
      chainId: 8453,
      protocol: "standard",
      bridge: getAddress("0x3154cf16ccdb4c6d922629664174b904d80f2c35"),
    },
    arbitrum: {
      name: "Arbitrum One",
      chainId: 42161,
      protocol: "arbitrum",
      bridge: getAddress("0x4Dbd4fc535Ac27206064B68FfCf827b0A60BAB3f"),
    },
  },
  [sepolia.id]: {
    optimism: {
      name: "OP Sepolia",
      chainId: 11155420,
      protocol: "standard",
      bridge: getAddress("0xfbb0621e0b23b5478b630bd55a5f21f67730b0f1"),
    },
    base: {
      name: "Base Sepolia",
      chainId: 84532,
      protocol: "standard",
      bridge: getAddress("0xfd0bf71f60660e2f608ed56e1659c450eb113120"),
    },
    arbitrum: {
      name: "Arbitrum Sepolia",
      chainId: 421614,
      protocol: "arbitrum",
      bridge: getAddress("0xaAe29B0366299461418F5324a79Afc425BE5ae21"),
    },
  },
} as const;

export type BridgeDestination = keyof (typeof BRIDGE_ROUTES)[keyof typeof BRIDGE_ROUTES];
type Route = { name: string; chainId: number; protocol: "standard" | "arbitrum"; bridge: Address };
type BridgeInput = { chainId: DraftChainId; amount: string; recipient: string; minGasLimit: string };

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
    standardBridge,
    arbSys,
    "0x4200000000000000000000000000000000000007", // L2 messengers
    "0x4200000000000000000000000000000000000016", // L2 message passers
    // OP and Base L1 messengers and portals
    "0x25ace71c97B33Cc4729CF772ae268934F7ab5fA1",
    "0x58Cc85b8D04EA49cC6DBd3CbFFd00B4B8D6cb3ef",
    "0x866E82a600A1414e583f7F13623F1aC5d58b0Afa",
    "0xC34855F4De64F1840e5686e64278da901e261f20",
    "0xbEb5Fc579115071764c7423A4f12eDde41f106Ed",
    "0x16Fc5058F25648194471939df75CF27A2fdC48BC",
    "0x49048044D57e1C92A77f79988d21Fa8fAF74E97e",
    "0x49f53e41452C74589E85cA1677426Ba426459e85",
    // Arbitrum bridges and outboxes
    "0x8315177aB297bA92A06054cE80a67Ed4DBd7ed3a",
    "0x38f918D0E9F1b721EDaA41302E399fa1B79333a9",
    "0x0B9857ae2D4A3DBe74ffE1d7DF045bb7F96E4840",
    "0x65f07C7D521164a4d5DaC6eB8Fac8DA067A3B78F",
  ].map((address) => address.toLowerCase()),
);

function buildBridgeCall(input: BridgeInput, route: Route, deposit: boolean) {
  const selfDeposit = deposit && route.protocol === "arbitrum";
  const { value } = buildTransfer({ recipient: route.bridge, amount: input.amount });
  if (selfDeposit && input.recipient.trim()) {
    throw new Error("Arbitrum Inbox deposits do not accept a separate recipient.");
  }
  const recipient = selfDeposit ? undefined : parseAddress(input.recipient);
  if (recipient && reserved.has(recipient.toLowerCase())) {
    throw new Error("Choose a recipient you control outside the bridge and messaging contracts.");
  }

  let minGasLimit: number | undefined;
  let signature: string;
  const args: (string | number)[] = recipient ? [recipient] : [];
  if (route.protocol === "standard") {
    const gas = input.minGasLimit.trim();
    if (!/^\d+$/.test(gas) || Number(gas) < 100000 || Number(gas) > 1000000) {
      throw new Error(
        "Minimum " + (deposit ? "L2" : "L1") + " gas must be a whole number from 100,000 to 1,000,000.",
      );
    }
    minGasLimit = Number(gas);
    signature = "bridgeETHTo(address,uint32,bytes)";
    args.push(minGasLimit, "0x");
  } else {
    if (input.minGasLimit.trim()) throw new Error("This Arbitrum call has no minimum relay gas input.");
    signature = deposit ? "depositEth()" : "withdrawEth(address)";
  }
  const data = encodeCall(signature, JSON.stringify(args));
  return { route, recipient, minGasLimit, signature, tx: { to: route.bridge, value, data } };
}

export function buildBridgeDeposit(input: BridgeInput & { destination: BridgeDestination }) {
  if (!isBridgeDepositSource(input.chainId)) throw new Error("Unknown deposit source chain.");
  const routes = BRIDGE_ROUTES[input.chainId];
  if (!Object.hasOwn(routes, input.destination))
    throw new Error("Choose OP, Base or Arbitrum as the destination.");
  return buildBridgeCall(input, routes[input.destination], true);
}

export function buildBridgeWithdrawal(input: BridgeInput) {
  const route = bridgeWithdrawalRoute(input.chainId);
  if (!route) throw new Error("Unknown withdrawal source chain.");
  return buildBridgeCall(input, route, false);
}
