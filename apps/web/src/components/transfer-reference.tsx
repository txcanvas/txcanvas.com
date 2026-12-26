import { chainRegistry, type BridgeKind, type DraftChainId } from "@txcanvas/core";
import { ArrowUpRight } from "lucide-react";
import { CopyButton } from "./common";

export const kinds = {
  standard: "Standard Bridge",
  arbitrum: "Arbitrum Bridge",
  ETH: "ETH · Stargate",
  USDC: "USDC · Circle",
  USDT0: "USDT0 · USDT on Ethereum · LayerZero",
} satisfies Record<BridgeKind, string>;

export function Hash({ id, hash }: { id: DraftChainId; hash: string }) {
  const explorer = chainRegistry[id].blockExplorers.default;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1">
      <code className="break-all text-xs">{hash}</code>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a
          className="flex items-center text-xs text-accent"
          href={explorer.url + "/tx/" + hash}
          target="_blank"
          rel="noreferrer"
        >
          View on {explorer.name} <ArrowUpRight size={14} />
        </a>
        <CopyButton text={hash} label="Copy hash" />
      </div>
    </div>
  );
}
