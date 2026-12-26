import { rpcDefaults, type DraftChainId } from "@txcanvas/core";

export const networks = {
  11155111: { short: "Sepolia", name: "Ethereum Sepolia", compact: "Sepolia" },
  1: { short: "Mainnet", name: "Ethereum Mainnet", compact: "Mainnet" },
  10: { short: "OP Mainnet", name: "OP Mainnet", compact: "OP" },
  8453: { short: "Base", name: "Base", compact: "Base" },
  42161: { short: "Arbitrum One", name: "Arbitrum One", compact: "Arb" },
  11155420: { short: "OP Sepolia", name: "OP Sepolia", compact: "OP Sep." },
  84532: { short: "Base Sepolia", name: "Base Sepolia", compact: "Base Sep." },
  421614: { short: "Arbitrum Sepolia", name: "Arbitrum Sepolia", compact: "Arb Sep." },
  130: { short: "Unichain", name: "Unichain", compact: "Unichain" },
  7777777: { short: "Zora", name: "Zora", compact: "Zora" },
  1301: { short: "Unichain Sepolia", name: "Unichain Sepolia", compact: "Uni Sep." },
  999999999: { short: "Zora Sepolia", name: "Zora Sepolia", compact: "Zora Sep." },
} satisfies Record<DraftChainId, { short: string; name: string; compact: string }>;

export function networkSlug(chainId: DraftChainId) {
  return networks[chainId].short.toLowerCase().replaceAll(" ", "-");
}

export const rpcUrls = {
  11155111: process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || rpcDefaults[11155111],
  1: process.env.NEXT_PUBLIC_MAINNET_RPC_URL || rpcDefaults[1],
  10: process.env.NEXT_PUBLIC_OP_RPC_URL || rpcDefaults[10],
  8453: process.env.NEXT_PUBLIC_BASE_RPC_URL || rpcDefaults[8453],
  42161: process.env.NEXT_PUBLIC_ARBITRUM_RPC_URL || rpcDefaults[42161],
  11155420: process.env.NEXT_PUBLIC_OP_SEPOLIA_RPC_URL || rpcDefaults[11155420],
  84532: process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || rpcDefaults[84532],
  421614: process.env.NEXT_PUBLIC_ARBITRUM_SEPOLIA_RPC_URL || rpcDefaults[421614],
  130: process.env.NEXT_PUBLIC_UNICHAIN_RPC_URL || rpcDefaults[130],
  7777777: process.env.NEXT_PUBLIC_ZORA_RPC_URL || rpcDefaults[7777777],
  1301: process.env.NEXT_PUBLIC_UNICHAIN_SEPOLIA_RPC_URL || rpcDefaults[1301],
  999999999: process.env.NEXT_PUBLIC_ZORA_SEPOLIA_RPC_URL || rpcDefaults[999999999],
} satisfies Record<DraftChainId, string>;

export function shorten(value: string) {
  return value.length > 18 ? value.slice(0, 8) + "…" + value.slice(-6) : value;
}

export function pretty(value: unknown) {
  return JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
}

export function message(error: unknown) {
  if (error instanceof Error) return error.message.split("\n")[0].slice(0, 200);
  return "Something went wrong. Check your inputs and retry.";
}

export type RecordResult = (title: string, output: string) => void;
