import {
  amountInUnits,
  buildCctpClaim,
  cctpChains,
  cctpMessenger,
  cctpEvidence,
  type CctpEvidence,
  cctpTransmitter,
  chainRegistry,
  type CctpClaim,
  type DraftChainId,
} from "@txcanvas/core";
import { concatHex, formatUnits, isHash, toFunctionSelector, toHex, type Address, type Hex } from "viem";

type Route = {
  source: DraftChainId;
  destination: DraftChainId;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
};

type Report =
  | { status: "pending" | "claimed" }
  | { status: "expired"; nonce?: Hex }
  | { status: "ready" | "retry"; claim: CctpClaim }
  | { status: "paid"; receipt: Hex; recipient: Address; paid: bigint; fee: bigint; nonce: Hex };

const iris = "https://iris-api.circle.com/v2";
const maxBytes = 64 * 1024;

function domains(input: Route) {
  input.signal.throwIfAborted();
  if (input.offline !== false || input.confirmed !== true) {
    throw new Error("Go online and confirm the CCTP lookup first.");
  }
  const source = cctpChains.find((c) => c.chainId === input.source);
  const destination = cctpChains.find((c) => c.chainId === input.destination);
  if (!source || !destination || source.domain === destination.domain) {
    throw new Error("Choose two different supported CCTP mainnets.");
  }
  return { from: source.domain, to: destination.domain };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Bound the decoded body even for compressed or chunked responses. Count JSON
// members before JSON.parse can silently discard duplicate keys.
async function readJson(response: Response, signal: AbortSignal, limit = maxBytes): Promise<unknown> {
  if (!response.body || Number(response.headers.get("content-length")) > limit) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error();
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    while (true) {
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) throw new Error();
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  const keys = text.match(/"(?:[^"\\]|\\.)*"|:/g)?.filter((token) => token === ":").length ?? 0;
  let members = 0;
  const result: unknown = JSON.parse(text, (key, value: unknown, context?: { source?: string }) => {
    if (record(value)) members += Object.keys(value).length;
    // Use the actual decimal token. Never multiply a floating point bps value.
    if (key === "minimumFee") {
      if (typeof value !== "number" || !context?.source) throw new Error();
      return context.source;
    }
    if (typeof value === "number" && (!Number.isSafeInteger(value) || context?.source !== String(value))) {
      throw new Error();
    }
    return value;
  });
  if (keys !== members) throw new Error();
  return result;
}

const notFound = Symbol("unindexed burn");

// Both Iris and the selected destination RPC use one bounded, no-retry request.
// Only a message lookup may interpret a 404 as an unindexed transaction.
async function request(url: string, signal: AbortSignal, body?: string, allowMissing = false) {
  signal.throwIfAborted();
  const active = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  try {
    const response = await fetch(url, {
      signal: active,
      method: body ? "POST" : "GET",
      body,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    });
    active.throwIfAborted();
    if (response.redirected || response.status !== 200) {
      void response.body?.cancel().catch(() => undefined);
      if (!response.redirected && response.status === 404 && allowMissing) return notFound;
      throw new Error();
    }
    const result = await readJson(response, active, body ? 1024 * 1024 : maxBytes);
    active.throwIfAborted();
    return result;
  } catch {
    signal.throwIfAborted();
    throw new Error(
      body ? "Could not verify the bridge RPC response." : "Could not verify Circle’s response.",
    );
  }
}

/** One explicit lookup. The requested amount and addresses never go to Iris. */
export async function quoteCctpFee(input: Route & { amount: string; fast: boolean }) {
  const { from, to } = domains(input);
  const { signal, fast } = input;
  const amount = amountInUnits(input.amount, 6, "USDC amount");
  if (typeof fast !== "boolean" || amount <= 0n || amount > 10_000_000n * 10n ** 6n) {
    throw new Error("Choose a CCTP transfer type and an amount up to 10,000,000 USDC.");
  }
  const fees = await request(iris + "/burn/USDC/fees/" + from + "/" + to, signal);
  signal.throwIfAborted();
  const invalid = "Invalid or unavailable Circle fee for this transfer type.";
  if (!Array.isArray(fees) || !fees.length || fees.length > 2) throw new Error(invalid);
  const tiers = new Map<number, string>();
  for (const item of fees) {
    if (!record(item)) throw new Error(invalid);
    const { finalityThreshold: level, minimumFee: bps } = item;
    if (
      (level !== 1000 && level !== 2000) ||
      tiers.has(level) ||
      typeof bps !== "string" ||
      !/^\d{1,4}(?:\.\d{1,8})?$/.test(bps)
    )
      throw new Error(invalid);
    tiers.set(level, bps);
  }
  const bps = tiers.get(fast ? 1000 : 2000);
  if (!bps) throw new Error(invalid);
  const fraction = bps.split(".")[1]?.length ?? 0;
  const denominator = 10_000n * 10n ** BigInt(fraction);
  // Round up once to a whole micro-USDC. No discretionary buffer or forwarding fee.
  const fee = (amount * BigInt(bps.replace(".", "")) + denominator - 1n) / denominator;
  if (fast && fee === 0n) throw new Error(invalid);
  if (fee >= amount) throw new Error("The quoted fee must be smaller than the USDC amount.");
  return { maxFee: formatUnits(fee, 6), bps };
}

function receiptRpc(url: string, signal: AbortSignal) {
  const endpoint = URL.canParse(url) ? new URL(url) : undefined;
  if (
    !endpoint ||
    endpoint.protocol !== "https:" ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash
  ) {
    throw new Error("Check the HTTPS RPC endpoint.");
  }
  let nextId = 0;
  async function read(method: string, params: unknown[] = []) {
    const id = ++nextId;
    const response = await request(url, signal, JSON.stringify({ jsonrpc: "2.0", method, id, params }));
    signal.throwIfAborted();
    if (
      !record(response) ||
      response.id !== id ||
      response.jsonrpc !== "2.0" ||
      "error" in response ||
      !("result" in response)
    )
      throw new Error("The RPC could not verify the CCTP transfer.");
    return response.result;
  }
  async function rpc(method: string, params: unknown[] = []) {
    const result = await read(method, params);
    if (typeof result !== "string") throw new Error("Expected a CCTP RPC data string.");
    return result;
  }
  async function word(to: Address, data: Hex, block: string) {
    const result = await rpc("eth_call", [{ to, data }, block]);
    if (!/^0x[0-9a-fA-F]{64}$/.test(result)) throw new Error("Invalid CCTP contract response.");
    return BigInt(result);
  }
  return { rpc, word, read };
}

type Read = (method: string, params?: unknown[]) => Promise<unknown>;

async function readReceipt(read: Read, hash: Hex) {
  const receipt = await read("eth_getTransactionReceipt", [hash]);
  if (receipt === null) return;
  if (
    !record(receipt) ||
    receipt.transactionHash !== hash ||
    !Array.isArray(receipt.logs) ||
    (receipt.status !== "0x0" && receipt.status !== "0x1") ||
    typeof receipt.from !== "string" ||
    !/^0x[0-9a-fA-F]{40}$/.test(receipt.from) ||
    typeof receipt.to !== "string" ||
    !/^0x[0-9a-fA-F]{40}$/.test(receipt.to) ||
    typeof receipt.blockNumber !== "string" ||
    !/^0x[1-9a-f][0-9a-f]{0,15}$/.test(receipt.blockNumber) ||
    typeof receipt.blockHash !== "string" ||
    !isHash(receipt.blockHash) ||
    BigInt(receipt.blockHash) === 0n
  )
    throw new Error("Invalid CCTP transaction receipt.");
  const { blockHash, blockNumber, logs } = receipt;
  const block = await read("eth_getBlockByNumber", [blockNumber, false]);
  const index = receipt.transactionIndex;
  if (
    !record(block) ||
    block.hash !== blockHash ||
    block.number !== blockNumber ||
    typeof index !== "string" ||
    !/^0x(?:0|[1-9a-f][0-9a-f]{0,7})$/.test(index) ||
    !Array.isArray(block.transactions) ||
    block.transactions[Number(index)] !== hash
  )
    throw new Error("The receipt is no longer in the canonical block.");
  function matching(expected: CctpEvidence) {
    const topicMatches = (value: unknown, topic: Hex | null) =>
      typeof value === "string" &&
      (topic === null ? /^0x0{24}[0-9a-fA-F]{40}$/.test(value) : value.toLowerCase() === topic.toLowerCase());
    const matches = logs.filter(
      (log) =>
        record(log) &&
        typeof log.address === "string" &&
        log.address.toLowerCase() === expected.address.toLowerCase() &&
        Array.isArray(log.topics) &&
        topicMatches(log.topics[0], expected.topics[0]) &&
        (expected.address === cctpTransmitter
          ? expected.topics.length === 1 || topicMatches(log.topics[2], expected.topics[2])
          : topicMatches(log.topics[1], expected.topics[1]) &&
            topicMatches(log.topics[2], expected.topics[2])),
    );
    const [entry] = matches;
    if (
      matches.length !== 1 ||
      entry.transactionHash !== hash ||
      entry.transactionIndex !== index ||
      entry.blockHash !== blockHash ||
      entry.blockNumber !== blockNumber ||
      entry.removed !== false ||
      entry.topics.length !== expected.topics.length ||
      typeof entry.logIndex !== "string" ||
      !/^0x(?:0|[1-9a-f][0-9a-f]{0,15})$/.test(entry.logIndex) ||
      !expected.topics.every((t, i) => topicMatches(entry.topics[i], t)) ||
      typeof entry.data !== "string" ||
      entry.data.toLowerCase() !== expected.data.toLowerCase()
    )
      throw new Error("The CCTP receipt does not contain a unique matching transfer event.");
    return BigInt(entry.logIndex);
  }
  return {
    matching,
    success: receipt.status === "0x1",
    blockNumber: BigInt(blockNumber),
    blockHash,
    index,
    to: receipt.to.toLowerCase(),
    from: receipt.from.toLowerCase(),
    empty: logs.length === 0,
  };
}

/** A separate, explicit Circle service request. This is never a blockchain transaction. */
export async function requestCctpReattestation(input: Route & { nonce: string }) {
  domains(input);
  const { nonce, signal } = input;
  if (!isHash(nonce) || BigInt(nonce) === 0n) throw new Error("Invalid CCTP nonce.");
  const active = AbortSignal.any([signal, AbortSignal.timeout(20000)]);
  try {
    const response = await fetch(iris + "/reattest/" + nonce, {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      redirect: "error",
      signal: active,
    });
    if (response.status !== 200 || response.redirected) throw new Error();
    const value = await readJson(response, active);
    active.throwIfAborted();
    if (
      !record(value) ||
      typeof value.nonce !== "string" ||
      !/^(?:0x[0-9a-fA-F]{64}|\d{1,78})$/.test(value.nonce) ||
      BigInt(value.nonce) !== BigInt(nonce)
    )
      throw new Error();
    return true;
  } catch {
    signal.throwIfAborted();
    throw new Error("No matching renewal confirmation from Circle. Check status before requesting again.");
  }
}

/** One explicit check. Iris supplies the hash-to-message association. Only
 * destination contract execution can validate the attestation for a new claim. */
export async function trackCctp(
  input: Route & { hash: string; destinationUrl: string; sourceUrl?: string; destinationHash?: string },
): Promise<Report> {
  const { from, to } = domains(input);
  const { source, destination, signal } = input;
  const hash = input.hash.trim().toLowerCase();
  if (!isHash(hash) || BigInt(hash) === 0n) throw new Error("Enter a 32-byte source transaction hash.");
  const target = input.destinationHash?.trim().toLowerCase();
  const destinationHash = target && isHash(target) ? target : undefined;
  if (target && (!input.sourceUrl || !destinationHash || BigInt(destinationHash) === 0n))
    throw new Error("Provide the source RPC and a nonzero destination transaction hash.");
  const origin = input.sourceUrl ? receiptRpc(input.sourceUrl, signal) : undefined;
  const { rpc, word, read } = receiptRpc(input.destinationUrl, signal);
  const chain = await rpc("eth_chainId");
  if (chain.toLowerCase() !== toHex(destination)) throw new Error("Unexpected CCTP destination RPC network.");
  if (origin && (await origin.rpc("eth_chainId")).toLowerCase() !== toHex(source))
    throw new Error("Unexpected CCTP source RPC network.");
  const response = await request(
    iris + "/messages/" + from + "?transactionHash=" + hash,
    signal,
    undefined,
    true,
  );
  signal.throwIfAborted();
  if (response === notFound) return { status: "pending" };
  if (
    !record(response) ||
    typeof response.sourceTxHash !== "string" ||
    response.sourceTxHash.toLowerCase() !== hash ||
    !Array.isArray(response.messages)
  )
    throw new Error("Circle did not return a matching source transaction.");
  if (response.messages.length === 0) return { status: "pending" };
  const [item] = response.messages;
  if (response.messages.length !== 1 || !record(item) || item.cctpVersion !== 2) {
    throw new Error("Only a single CCTP V2 message is supported.");
  }
  const { decodedMessage, message, attestation, eventNonce } = item;
  if (
    decodedMessage != null &&
    (!record(decodedMessage) ||
      (decodedMessage.sourceDomain !== from && decodedMessage.sourceDomain !== String(from)) ||
      (decodedMessage.destinationDomain !== to && decodedMessage.destinationDomain !== String(to)))
  )
    throw new Error("Circle reported a different transfer route.");
  if (item.status === "pending_confirmations") return { status: "pending" };
  if (item.status !== "complete" || typeof message !== "string" || typeof attestation !== "string") {
    throw new Error("A complete CCTP message and attestation are required.");
  }
  const claim = buildCctpClaim({ source, destination, message, attestation });
  if (
    typeof eventNonce !== "string" ||
    !/^(?:0x[0-9a-fA-F]{64}|\d{1,78})$/.test(eventNonce) ||
    BigInt(eventNonce) !== BigInt(claim.nonce)
  )
    throw new Error("Circle returned an inconsistent message nonce.");

  const evidence = cctpEvidence(message.trim().toLowerCase() as Hex);
  if (origin) {
    const burn = await readReceipt(origin.read, hash);
    if (
      !burn ||
      !burn.success ||
      burn.from !== claim.sender.toLowerCase() ||
      burn.to !== cctpMessenger.toLowerCase()
    )
      throw new Error("A successful direct burn from the attested sender is required.");
    burn.matching(evidence.sent);
  }
  const receipt = destinationHash ? await readReceipt(read, destinationHash) : undefined;
  if (destinationHash && !receipt) return { status: "pending" };
  // Pin all reads and the exact draft simulation to the same destination block.
  const block = await rpc("eth_blockNumber");
  if (!/^0x[1-9a-fA-F][0-9a-fA-F]{0,15}$/.test(block)) throw new Error("Invalid destination block.");
  const nonceData = concatHex([toFunctionSelector("usedNonces(bytes32)"), claim.nonce]);
  const used = await word(cctpTransmitter, nonceData, block);
  signal.throwIfAborted();
  if (receipt && receipt.blockNumber > BigInt(block))
    throw new Error("The destination snapshot predates the receipt.");
  if (used === 1n) {
    if (!receipt || !destinationHash || !receipt.success) return { status: "claimed" };
    const mint = receipt.matching(evidence.mint),
      payout = receipt.matching(evidence.payout),
      received = receipt.matching(evidence.received);
    if (mint >= payout || payout >= received) throw new Error("Unexpected CCTP event order.");
    return {
      status: "paid",
      receipt: destinationHash,
      recipient: claim.recipient,
      paid: claim.amount - claim.fee,
      fee: claim.fee,
      nonce: claim.nonce,
    };
  }
  if (used !== 0n) throw new Error("Invalid destination nonce status.");
  if (receipt) {
    if (receipt.success || !receipt.empty || receipt.to !== cctpTransmitter.toLowerCase())
      throw new Error("Destination receipt conflicts with the unused nonce.");
    const failed = await read("eth_getTransactionByHash", [destinationHash]);
    if (
      !record(failed) ||
      failed.hash !== destinationHash ||
      failed.blockHash !== receipt.blockHash ||
      failed.blockNumber !== toHex(receipt.blockNumber) ||
      failed.transactionIndex !== receipt.index ||
      typeof failed.from !== "string" ||
      failed.from.toLowerCase() !== receipt.from ||
      typeof failed.to !== "string" ||
      failed.to.toLowerCase() !== receipt.to ||
      failed.value !== "0x0" ||
      typeof failed.input !== "string" ||
      failed.input.toLowerCase() !== claim.tx.data.toLowerCase()
    )
      throw new Error(
        "This failed transaction does not match the current mint. Clear the destination hash to check the latest attestation.",
      );
  }
  if (claim.expirationBlock !== 0n) {
    // Nitro's EVM NUMBER opcode reports an L1 height, unlike eth_blockNumber.
    const height =
      destination === 42161
        ? await word(
            chainRegistry[42161].contracts.multicall3.address,
            toFunctionSelector("getBlockNumber()"),
            block,
          )
        : BigInt(block);
    signal.throwIfAborted();
    if (!height) throw new Error("Invalid destination EVM block height.");
    if (height >= claim.expirationBlock)
      return origin ? { status: "expired", nonce: claim.nonce } : { status: "expired" };
  }
  const simulated = await word(cctpTransmitter, claim.tx.data, block);
  signal.throwIfAborted();
  if (simulated !== 1n) throw new Error("The destination did not accept receiveMessage.");
  return { status: receipt ? "retry" : "ready", claim };
}
