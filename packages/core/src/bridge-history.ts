import { isHash, zeroHash, type Hex } from "viem";
import { arbGateways, arbTokenPairs } from "./arb-bridge";
import { BRIDGE_ROUTES, bridgeTokenPairs, bridgeWithdrawalRoute, isBridgeDepositSource } from "./bridge";
import { decodeCall } from "./calldata";
import { cctpChains, cctpTestChains, cctpNetwork } from "./cctp";
import { isSupportedChainId, type DraftChainId } from "./chains";
import { oftChains } from "./oft";
import { stargateChains } from "./stargate";
import type { Transaction } from "./transaction";

export type BridgeKind = "standard" | "arbitrum" | "ETH" | "USDT0" | "USDC";
export type HistoryRoute = { kind: BridgeKind; source: DraftChainId; destination: DraftChainId };
export type BridgeTransfer = HistoryRoute & { hash: Hex; destinationHash?: Hex; addedAt: number };
export const historyLimit = 50;

function directRoutes(kind: BridgeKind, deployments: readonly { chainId: DraftChainId }[]): HistoryRoute[] {
  return deployments.flatMap(({ chainId: source }) =>
    deployments
      .filter((d) => d.chainId !== source)
      .map(({ chainId: destination }) => ({ kind, source, destination })),
  );
}

export const historyRoutes: readonly HistoryRoute[] = [
  ...([1, 11155111] as const).flatMap((source) =>
    Object.values(BRIDGE_ROUTES[source]).flatMap(({ chainId, protocol: kind }) => [
      { kind, source, destination: chainId },
      { kind, source: chainId, destination: source },
    ]),
  ),
  ...directRoutes("ETH", stargateChains),
  ...directRoutes("USDC", cctpChains),
  ...directRoutes("USDC", cctpTestChains),
  ...directRoutes("USDT0", oftChains),
];

export function transferKey({ source, hash }: Pick<BridgeTransfer, "source" | "hash">) {
  return source + "-" + hash.toLowerCase();
}

function transactionHash(hash: unknown): Hex {
  if (typeof hash !== "string" || !isHash(hash.trim()) || hash.trim().toLowerCase() === zeroHash)
    throw new Error("Enter a nonzero 32-byte transaction hash starting with 0x.");
  return hash.trim().toLowerCase() as Hex;
}

// Rebuild each record from a fixed allowlist. Stored or pasted hashes are hints, never evidence.
export function bridgeTransfer(value: unknown): BridgeTransfer {
  if (!value || typeof value !== "object") throw new Error("Invalid transfer.");
  const { kind, source, destination, hash, destinationHash, addedAt } = value as Partial<
    Omit<BridgeTransfer, "destinationHash">
  > & { destinationHash?: unknown };
  const route = historyRoutes.find(
    (r) => r.source === source && r.destination === destination && r.kind === kind,
  );
  if (
    !route ||
    typeof addedAt !== "number" ||
    !Number.isSafeInteger(addedAt) ||
    addedAt <= 0 ||
    addedAt > 8640000000000000
  )
    throw new Error("Choose a supported bridge route and date.");
  return {
    ...route,
    hash: transactionHash(hash),
    addedAt,
    ...(destinationHash === undefined || destinationHash === ""
      ? {}
      : { destinationHash: transactionHash(destinationHash) }),
  };
}

export function readBridgeHistory(text: string): BridgeTransfer[] {
  if (text.length > 32768) throw new Error("Saved bridge history is too large.");
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows) || rows.length > historyLimit) throw new Error("Invalid bridge history.");
  const seen = new Set<string>();
  const items: BridgeTransfer[] = [];
  for (const row of rows) {
    try {
      const item = bridgeTransfer(row),
        key = transferKey(item);
      if (!seen.has(key)) items.push(item);
      seen.add(key);
    } catch {
      /* Skip removed networks and malformed entries independently. */
    }
  }
  return items;
}

// Only infer the route of direct calls. No approvals, incoming claims, wallet batches, or retries.
export function recognizeBridgeSend(source: DraftChainId, tx: Transaction): HistoryRoute | undefined {
  if (!isSupportedChainId(source)) return;
  try {
    const { signature, args } = decodeCall(tx.data);
    if (!Array.isArray(args)) return;
    const to = tx.to.toLowerCase();
    function route(kind: BridgeKind, destination?: DraftChainId) {
      return historyRoutes.find(
        (r) => r.kind === kind && r.source === source && r.destination === destination,
      );
    }
    const circle = cctpNetwork(source);
    if (
      signature.startsWith("depositForBurn(") &&
      to === circle.messenger.toLowerCase() &&
      circle.chains.some((c) => c.chainId === source && c.usdc === args[3])
    )
      return route("USDC", circle.chains.find((c) => c.domain === args[1])?.chainId);
    if (
      signature.startsWith("sendToken(") &&
      stargateChains.some((c) => c.chainId === source && c.pool.toLowerCase() === to)
    )
      return route("ETH", stargateChains.find((c) => c.eid === args[0][0])?.chainId);
    if (
      signature.startsWith("send(") &&
      oftChains.some((c) => c.chainId === source && c.oft.toLowerCase() === to)
    )
      return route("USDT0", oftChains.find((c) => c.eid === args[0][0])?.chainId);
    if (
      (source === 1 &&
        to === arbGateways.l1Router.toLowerCase() &&
        signature === "outboundTransfer(address,address,uint256,uint256,uint256,bytes)") ||
      (source === 42161 &&
        to === arbGateways.l2Router.toLowerCase() &&
        signature === "outboundTransfer(address,address,uint256,bytes)")
    ) {
      if (arbTokenPairs.some((p) => p.l1 === args[0])) return route("arbitrum", source === 1 ? 42161 : 1);
      return;
    }
    const deposit = isBridgeDepositSource(source);
    const endpoint = deposit
      ? Object.values(BRIDGE_ROUTES[source]).find((r) => r.bridge.toLowerCase() === to)
      : bridgeWithdrawalRoute(source);
    if (!endpoint || endpoint.bridge.toLowerCase() !== to) return;
    if (endpoint.protocol === "arbitrum") {
      if (
        tx.value > 0n &&
        (deposit ? signature.startsWith("depositEth(") : signature === "withdrawEth(address)")
      )
        return route("arbitrum", endpoint.chainId);
    } else if (
      (signature.startsWith("bridgeETHTo(") && tx.value > 0n) ||
      (signature.startsWith("bridgeERC20To(") &&
        bridgeTokenPairs(deposit ? endpoint.chainId : source).some(
          (p) => p.l1 === args[deposit ? 0 : 1] && p.l2 === args[deposit ? 1 : 0],
        ))
    ) {
      return route("standard", endpoint.chainId);
    }
  } catch {
    /* Unknown or non-canonical calldata is not a bridge history entry. */
  }
}
