import {
  amountInUnits,
  buildCctpClaim,
  cctpChains,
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

type Report = { status: "pending" | "claimed" | "ready" | "expired"; claim?: CctpClaim };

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
async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!response.body || Number(response.headers.get("content-length")) > maxBytes) {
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
      if (size > maxBytes) throw new Error();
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
    const result = await readJson(response, active);
    active.throwIfAborted();
    return result;
  } catch {
    signal.throwIfAborted();
    throw new Error(
      body ? "Could not verify the destination RPC response." : "Could not verify Circle’s response.",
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

function destinationRpc(url: string, signal: AbortSignal) {
  const endpoint = URL.canParse(url) ? new URL(url) : undefined;
  if (
    !endpoint ||
    endpoint.protocol !== "https:" ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash
  ) {
    throw new Error("Check the HTTPS destination RPC endpoint.");
  }
  let nextId = 0;
  async function rpc(method: string, params: unknown[] = []) {
    const id = ++nextId;
    const response = await request(url, signal, JSON.stringify({ jsonrpc: "2.0", method, id, params }));
    signal.throwIfAborted();
    if (
      !record(response) ||
      response.id !== id ||
      response.jsonrpc !== "2.0" ||
      "error" in response ||
      typeof response.result !== "string"
    )
      throw new Error("The destination RPC could not verify the CCTP transfer.");
    return response.result;
  }
  async function word(to: Address, data: Hex, block: string) {
    const result = await rpc("eth_call", [{ to, data }, block]);
    if (!/^0x[0-9a-fA-F]{64}$/.test(result)) throw new Error("Invalid CCTP contract response.");
    return BigInt(result);
  }
  return { rpc, word };
}

/** One explicit check. Iris supplies the hash-to-message association. Only
 * destination contract execution can validate the attestation for a new claim. */
export async function trackCctp(input: Route & { hash: string; destinationUrl: string }): Promise<Report> {
  const { from, to } = domains(input);
  const { source, destination, signal } = input;
  const hash = input.hash.trim().toLowerCase();
  if (!isHash(hash) || BigInt(hash) === 0n) throw new Error("Enter a 32-byte source transaction hash.");
  const { rpc, word } = destinationRpc(input.destinationUrl, signal);
  const chain = await rpc("eth_chainId");
  if (chain.toLowerCase() !== toHex(destination)) throw new Error("Unexpected CCTP destination RPC network.");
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

  // Pin all reads and the exact draft simulation to the same destination block.
  const block = await rpc("eth_blockNumber");
  if (!/^0x[1-9a-fA-F][0-9a-fA-F]{0,15}$/.test(block)) throw new Error("Invalid destination block.");
  const nonceData = concatHex([toFunctionSelector("usedNonces(bytes32)"), claim.nonce]);
  const used = await word(cctpTransmitter, nonceData, block);
  signal.throwIfAborted();
  if (used === 1n) return { status: "claimed" };
  if (used !== 0n) throw new Error("Invalid destination nonce status.");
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
    if (height >= claim.expirationBlock) return { status: "expired" };
  }
  const simulated = await word(cctpTransmitter, claim.tx.data, block);
  signal.throwIfAborted();
  if (simulated !== 1n) throw new Error("The destination did not accept receiveMessage.");
  return { status: "ready", claim };
}
