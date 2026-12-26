import { layerZeroRoute } from "@txcanvas/core";
import {
  concatHex,
  toFunctionSelector,
  zeroHash,
  type Address,
  encodeAbiParameters,
  padHex,
  parseAbiParameters,
  toEventSelector,
  toHex,
  type Hex,
} from "viem";
import { type Read, findIndexedEvent, logWindow, receiptRpc, record } from "./delivery-discovery-rpc";
import { verifyLayerZeroDelivery, type LayerZeroDelivery } from "./layerzero-delivery";
import { trackLayerZero } from "./layerzero-status";

type Request = Parameters<typeof verifyLayerZeroDelivery>[0] & { scan?: boolean; historical?: boolean };
type Result = LayerZeroDelivery & { destinationHash?: Hex };

// Lazy nonce can advance past an out-of-order packet. Require the payload
// to have been cleared too. For native ETH, the payment may be cached until
// a later retry. These reads only narrow a search, never establish a payment.
async function historicalWindow(input: Request, report: LayerZeroDelivery, read: Read, end: bigint) {
  const { source, destination } = layerZeroRoute(input);
  const { nonce, guid } = report;
  if (nonce === undefined || !guid) return;
  const path = [destination.app, source.eid, padHex(source.app)] as const;
  const lazy = concatHex([
    toFunctionSelector("lazyInboundNonce(address,uint32,bytes32)"),
    encodeAbiParameters(parseAbiParameters("address,uint32,bytes32"), path),
  ]);
  const payload = concatHex([
    toFunctionSelector("inboundPayloadHash(address,uint32,bytes32,uint64)"),
    encodeAbiParameters(parseAbiParameters("address,uint32,bytes32,uint64"), [...path, nonce]),
  ]);
  const cache = concatHex([toFunctionSelector("unreceivedTokens(bytes32,uint8)"), guid, zeroHash]);
  async function word(to: Address, data: Hex, block: bigint) {
    const value = await read("eth_call", [{ to, data }, toHex(block)]);
    if (value === "0x" && data === lazy) return 0n;
    if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value))
      throw new Error("Invalid LayerZero historical response.");
    return BigInt(value);
  }
  async function cleared(block: bigint) {
    const cursor = await word(destination.endpoint, lazy, block);
    if (cursor >= 1n << 64n) throw new Error("Invalid historical LayerZero nonce.");
    if (cursor < nonce! || (await word(destination.endpoint, payload, block)) !== 0n) return false;
    return !!report.cached || !destination.pool || (await word(destination.pool, cache, block)) === 0n;
  }
  let lo = 1n,
    hi = end;
  for (let i = 0; i < 22 && hi - lo >= logWindow; i++) {
    const mid = (lo + hi) / 2n;
    if (await cleared(mid)) hi = mid;
    else lo = mid + 1n;
  }
  if (hi - lo < logWindow) return { lo, hi };
}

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
  const expected = report.cached
    ? {
        address: destination.pool ?? destination.app,
        topics: [toEventSelector("UnreceivedTokenCached(bytes32,uint8,uint32,address,uint256,bytes)")],
        data: encodeAbiParameters(parseAbiParameters("bytes32,uint8,uint32,address,uint256,bytes"), [
          guid,
          0,
          source.eid,
          recipient,
          received,
          "0x",
        ]),
      }
    : {
        address: destination.pool ?? destination.app,
        topics: [toEventSelector("OFTReceived(bytes32,uint32,address,uint256)"), guid, padHex(recipient)],
        data: encodeAbiParameters(parseAbiParameters("uint32,uint256"), [source.eid, received]),
      };
  // The cache event is not indexed by GUID. Only consider the exact event body.
  const eventRead: Read = report.cached
    ? async (method, params) => {
        const logs = await read(method, params);
        if (!Array.isArray(logs)) throw new Error("Invalid Stargate event response.");
        return logs.filter(
          (log) => record(log) && typeof log.data === "string" && log.data.toLowerCase() === expected.data,
        );
      }
    : read;
  const first = head > logWindow ? head - logWindow + 1n : 1n;
  let found = await findIndexedEvent(eventRead, expected, first, head);
  if (!found && first > 1n && input.historical === true) {
    const range = await historicalWindow(input, report, read, first - 1n);
    if (range) found = await findIndexedEvent(eventRead, expected, range.lo, range.hi);
  }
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
        log.topics.length === expected.topics.length &&
        expected.topics.every((t, i) => t === (log.topics as unknown[])[i]) &&
        log.data === expected.data,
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
  if (result.status !== "executed" && !(result.cached && input.historical)) return result;
  const payout = await findPayout(input, result);
  input.signal.throwIfAborted();
  if (!payout) return result;
  const verified = await recheck(payout);
  if (result.cached && verified.status === "ready-to-retry" && verified.action?.kind === "retryReceiveToken")
    return verified;
  if (verified.status !== "delivered")
    throw new Error("No matching payout was verified for the discovered event.");
  return verified;
}
