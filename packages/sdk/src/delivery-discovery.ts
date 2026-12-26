import { layerZeroRoute } from "@txcanvas/core";
import { encodeAbiParameters, padHex, parseAbiParameters, toEventSelector, toHex, type Hex } from "viem";
import { findIndexedEvent, logWindow, receiptRpc, record } from "./delivery-discovery-rpc";
import { verifyLayerZeroDelivery, type LayerZeroDelivery } from "./layerzero-delivery";
import { trackLayerZero } from "./layerzero-status";

type Request = Parameters<typeof verifyLayerZeroDelivery>[0] & { scan?: boolean };
type Result = LayerZeroDelivery & { destinationHash?: Hex };

// OFTReceived follows the mint or native payout. A cached ETH retry has its
// own OFTReceived transaction and can differ from the original Scan receipt.
async function findPayout(input: Request, report: LayerZeroDelivery) {
  const { guid, recipient, received } = report;
  if (!guid || !recipient || !received) return;
  const { source, destination } = layerZeroRoute(input);
  const { rpc, read } = receiptRpc(input.destinationUrl, input.signal);
  if ((await rpc("eth_chainId")).toLowerCase() !== toHex(destination.chainId))
    throw new Error("Unexpected LayerZero destination RPC network.");
  const block = await rpc("eth_blockNumber");
  if (!/^0x[1-9a-fA-F][0-9a-fA-F]{0,15}$/.test(block)) throw new Error("Invalid destination block.");
  const head = BigInt(block);
  const expected = {
    address: destination.pool ?? destination.app,
    topics: [toEventSelector("OFTReceived(bytes32,uint32,address,uint256)"), guid, padHex(recipient)],
    data: encodeAbiParameters(parseAbiParameters("uint32,uint256"), [source.eid, received]),
  };
  const found = await findIndexedEvent(read, expected, head > logWindow ? head - logWindow + 1n : 1n, head);
  if (!found) return;
  const receipt = await read("eth_getTransactionReceipt", [found.hash]);
  if (
    !record(receipt) ||
    receipt.status !== "0x1" ||
    receipt.transactionHash !== found.hash ||
    receipt.blockHash !== found.blockHash ||
    receipt.blockNumber !== toHex(found.blockNumber) ||
    receipt.transactionIndex !== found.index ||
    !Array.isArray(receipt.logs) ||
    !receipt.logs.some(
      (log) =>
        record(log) &&
        log.logIndex === toHex(found.logIndex) &&
        typeof log.address === "string" &&
        log.address.toLowerCase() === expected.address.toLowerCase() &&
        Array.isArray(log.topics) &&
        log.topics[0] === expected.topics[0] &&
        log.topics[1] === guid,
    )
  )
    throw new Error("The discovered payment no longer matches its destination receipt.");
  return found.hash;
}

/** One consented history check. Source evidence and current destination state
 * precede discovery. No polling, external indexer by default, signing or submission. */
export async function verifyTrackedDelivery(request: Request): Promise<Result> {
  const input = { ...request, signal: AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]) };
  const initial = await verifyLayerZeroDelivery(input);
  input.signal.throwIfAborted();
  const supplied = input.destinationHash?.trim().toLowerCase() as Hex | undefined;
  const original: Result =
    supplied && initial.status !== "pending" ? { ...initial, destinationHash: supplied } : initial;
  if (!initial.guid || initial.status === "delivered" || initial.status === "ready-to-retry") return original;

  async function recheck(candidate: Hex): Promise<Result> {
    const verified = await verifyLayerZeroDelivery({ ...input, destinationHash: candidate });
    input.signal.throwIfAborted();
    if (
      verified.guid !== initial.guid ||
      verified.nonce !== initial.nonce ||
      verified.sender !== initial.sender ||
      verified.recipient !== initial.recipient ||
      verified.received !== initial.received ||
      verified.amount !== initial.amount
    )
      throw new Error("The source transfer changed during discovery. Check the source transaction again.");
    return verified.status === "pending" ? original : { ...verified, destinationHash: candidate };
  }

  let result = original;
  if (!supplied && input.scan === true) {
    // An unavailable explorer cannot invalidate independent RPC evidence.
    const scan = await trackLayerZero(input).catch(() => undefined);
    input.signal.throwIfAborted();
    if (scan?.guid && scan.guid !== initial.guid)
      throw new Error("LayerZero Scan reported a different message GUID.");
    if (scan?.destinationHash) result = await recheck(scan.destinationHash);
  }
  // A cleared nonce can mean the packet was skipped. Only a matching receipt
  // can upgrade this to delivered. Check the recent window even with an old
  // cache hash so that a later direct Stargate payout can supersede it.
  if (result.status !== "executed") return result;
  const payout = await findPayout(input, result);
  input.signal.throwIfAborted();
  if (!payout) return result;
  const verified = await recheck(payout);
  if (verified.status !== "delivered")
    throw new Error("No matching payout was verified for the discovered event.");
  return verified;
}
