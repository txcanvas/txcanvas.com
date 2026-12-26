import {
  arbitrum,
  arbitrumSepolia,
  base,
  baseSepolia,
  mainnet,
  optimism,
  optimismSepolia,
  sepolia,
  unichain,
  unichainSepolia,
  zora,
  zoraSepolia,
} from "viem/chains";

export const chainRegistry = {
  [sepolia.id]: sepolia,
  [mainnet.id]: mainnet,
  [optimism.id]: optimism,
  [base.id]: base,
  [arbitrum.id]: arbitrum,
  [optimismSepolia.id]: optimismSepolia,
  [baseSepolia.id]: baseSepolia,
  [arbitrumSepolia.id]: arbitrumSepolia,
  [unichain.id]: unichain,
  [zora.id]: zora,
  [unichainSepolia.id]: unichainSepolia,
  [zoraSepolia.id]: zoraSepolia,
} as const;

export type DraftChainId = keyof typeof chainRegistry;

// The first entry is wagmi's default. Keep it on Ethereum Sepolia.
export const supportedChains = [
  sepolia,
  mainnet,
  optimism,
  base,
  arbitrum,
  unichain,
  zora,
  optimismSepolia,
  baseSepolia,
  arbitrumSepolia,
  unichainSepolia,
  zoraSepolia,
] as const;

export function isSupportedChainId(value: unknown): value is DraftChainId {
  return typeof value === "number" && Number.isSafeInteger(value) && Object.hasOwn(chainRegistry, value);
}

export function isProductionChain(id: DraftChainId) {
  const chain = chainRegistry[id];
  return !("testnet" in chain && chain.testnet);
}

export const rpcDefaults = {
  [mainnet.id]: "https://ethereum-rpc.publicnode.com",
  [sepolia.id]: "https://ethereum-sepolia-rpc.publicnode.com",
  [optimism.id]: "https://mainnet.optimism.io",
  [optimismSepolia.id]: "https://sepolia.optimism.io",
  [base.id]: "https://mainnet.base.org",
  [baseSepolia.id]: "https://sepolia.base.org",
  [arbitrum.id]: "https://arb1.arbitrum.io/rpc",
  [arbitrumSepolia.id]: "https://sepolia-rollup.arbitrum.io/rpc",
  [unichain.id]: "https://mainnet.unichain.org",
  [zora.id]: "https://rpc.zora.energy",
  [unichainSepolia.id]: "https://sepolia.unichain.org",
  [zoraSepolia.id]: "https://sepolia.rpc.zora.energy",
} satisfies Record<DraftChainId, string>;
