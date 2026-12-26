import {
  bridgeWithdrawalRoute,
  chainRegistry,
  decodeCall,
  isSupportedChainId,
  opDeployments,
  parseAddress,
  type DraftChainId,
} from "@txcanvas/core";
import { BaseError, createPublicClient, http, isHash, toHex, type Chain, type PublicClient } from "viem";
import { arbitrumOutbox, trackArbitrum } from "./arb-withdrawal";
import { trackOptimism } from "./op-withdrawal";
import type { WithdrawalReport } from "./withdrawal-shared";

export type { WithdrawalReport };

type ClaimRequest = {
  parent: DraftChainId;
  source: DraftChainId;
  hash: string;
  proofSubmitter?: string;
  parentUrl: string;
  sourceUrl: string;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
};

function reader(chain: Chain, url: string, signal: AbortSignal): PublicClient {
  return createPublicClient({
    chain,
    cacheTime: 0,
    ccipRead: false,
    transport: http(url, {
      timeout: 20_000,
      retryCount: 0,
      fetchOptions: { signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" },
    }),
  });
}

async function checkedReader(chain: Chain, url: string, signal: AbortSignal) {
  const client = reader(chain, url, signal);
  const result = await client.request({ method: "eth_chainId" });
  if (result !== toHex(chain.id)) throw new Error("Unexpected RPC network. Check chain ID " + chain.id + ".");
  return client;
}

// A tracker cannot choose the receiving address, method or native payment for an L1 draft.
function validateAction(source: DraftChainId, report: WithdrawalReport) {
  const { status, action } = report;
  if (!action) {
    if (status === "ready-to-prove" || status === "ready-to-claim")
      throw new Error("Missing withdrawal draft.");
    return;
  }
  const portal = opDeployments[source]?.portal;
  const target = portal ?? arbitrumOutbox(source);
  const { tx, kind } = action;
  const expected =
    kind === "prove"
      ? "proveWithdrawalTransaction"
      : portal
        ? opDeployments[source]?.outputOracle
          ? "finalizeWithdrawalTransaction"
          : "finalizeWithdrawalTransactionExternalProof"
        : "executeTransaction";
  if (
    !target ||
    parseAddress(tx.to) !== parseAddress(target) ||
    tx.value !== 0n ||
    (kind === "prove" && !portal) ||
    status !== "ready-to-" + kind ||
    !decodeCall(tx.data).signature.startsWith(expected + "(")
  ) {
    throw new Error("The proof does not match the L1 withdrawal route.");
  }
}

/** Read only. The user must review and sign the generated L1 call separately. */
export async function trackWithdrawal(request: ClaimRequest): Promise<WithdrawalReport> {
  const { source, parent, signal } = request;
  signal.throwIfAborted();
  const route = bridgeWithdrawalRoute(source);
  if (!isSupportedChainId(source) || !route || route.chainId !== parent)
    throw new Error("Select the Ethereum parent of the withdrawal network.");
  if (request.offline !== false || request.confirmed !== true)
    throw new Error("Confirm both RPC endpoints before tracking a withdrawal.");
  const hash = request.hash.trim();
  if (!isHash(hash) || /^0x0+$/i.test(hash)) throw new Error("Enter a 32-byte L2 transaction hash.");
  const proofSubmitter = request.proofSubmitter?.trim() ? parseAddress(request.proofSubmitter) : undefined;
  if (proofSubmitter && opDeployments[source]?.outputOracle)
    throw new Error("Hemi does not use a proof submitter.");
  if (proofSubmitter && route.protocol === "arbitrum")
    throw new Error("Arbitrum does not use a proof submitter.");
  try {
    // Check both chains before disclosing the hash or any address to either endpoint.
    const [l1, l2] = await Promise.all([
      checkedReader(chainRegistry[parent], request.parentUrl, signal),
      checkedReader(chainRegistry[source], request.sourceUrl, signal),
    ]);
    signal.throwIfAborted();
    const track = route.protocol === "arbitrum" ? trackArbitrum : trackOptimism;
    const report = await track({ chainId: source, hash, l1, l2, signal, proofSubmitter });
    signal.throwIfAborted();
    validateAction(source, report);
    return report;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof BaseError)
      throw new Error(
        "The RPC could not verify this withdrawal. Check archive and proof support, then retry.",
      );
    throw error;
  }
}
