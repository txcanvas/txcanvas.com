import { MAINNET_RPC_URL, SEPOLIA_RPC_URL } from "@txcanvas/sdk";
import { mainnet, sepolia } from "viem/chains";

export const networks = {
  [sepolia.id]: { short: "Sepolia", name: "Ethereum Sepolia" },
  [mainnet.id]: { short: "Mainnet", name: "Ethereum Mainnet" },
} as const;

export const rpcUrls = {
  [sepolia.id]: process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || SEPOLIA_RPC_URL,
  [mainnet.id]: process.env.NEXT_PUBLIC_MAINNET_RPC_URL || MAINNET_RPC_URL,
} as const;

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
