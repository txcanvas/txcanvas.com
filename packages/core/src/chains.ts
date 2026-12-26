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
  worldchain,
  worldchainSepolia,
  mode,
  modeTestnet,
  ink,
  linea,
  inkSepolia,
  lineaSepolia,
  soneium,
  megaeth,
  soneiumMinato,
  megaethTestnet,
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
  [worldchain.id]: worldchain,
  [mode.id]: mode,
  [worldchainSepolia.id]: worldchainSepolia,
  [modeTestnet.id]: modeTestnet,
  [ink.id]: ink,
  [linea.id]: linea,
  [inkSepolia.id]: inkSepolia,
  [lineaSepolia.id]: lineaSepolia,
  [soneium.id]: soneium,
  [megaeth.id]: megaeth,
  [soneiumMinato.id]: soneiumMinato,
  [megaethTestnet.id]: megaethTestnet,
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
  worldchain,
  mode,
  ink,
  linea,
  soneium,
  megaeth,
  optimismSepolia,
  baseSepolia,
  arbitrumSepolia,
  unichainSepolia,
  zoraSepolia,
  worldchainSepolia,
  modeTestnet,
  inkSepolia,
  lineaSepolia,
  soneiumMinato,
  megaethTestnet,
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
  [worldchain.id]: "https://worldchain-mainnet.g.alchemy.com/public",
  [mode.id]: "https://mainnet.mode.network",
  [worldchainSepolia.id]: "https://worldchain-sepolia.g.alchemy.com/public",
  [modeTestnet.id]: "https://sepolia.mode.network",
  [ink.id]: "https://rpc-gel.inkonchain.com",
  [linea.id]: "https://rpc.linea.build",
  [inkSepolia.id]: "https://rpc-gel-sepolia.inkonchain.com",
  [lineaSepolia.id]: "https://rpc.sepolia.linea.build",
  [soneium.id]: "https://rpc.soneium.org",
  [megaeth.id]: "https://mainnet.megaeth.com/rpc",
  [soneiumMinato.id]: "https://rpc.minato.soneium.org",
  [megaethTestnet.id]: "https://carrot.megaeth.com/rpc",
} satisfies Record<DraftChainId, string>;
