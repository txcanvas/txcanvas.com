import { isHash, toHex, zeroHash, type Address, type Hex } from "viem";

const maxBytes = 64 * 1024;
export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Bound the decoded body even for compressed or chunked responses. Count JSON
// members before JSON.parse can silently discard duplicate keys.
export async function readJson(response: Response, signal: AbortSignal, limit = maxBytes): Promise<unknown> {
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

export const notFound = Symbol("unindexed burn");

// Both Iris and the selected destination RPC use one bounded, no-retry request.
// Only a message lookup may interpret a 404 as an unindexed transaction.
export async function request(url: string, signal: AbortSignal, body?: string, allowMissing = false) {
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

export function receiptRpc(url: string, signal: AbortSignal) {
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
      throw new Error("The RPC could not verify the bridge transfer.");
    return response.result;
  }
  async function rpc(method: string, params: unknown[] = []) {
    const result = await read(method, params);
    if (typeof result !== "string") throw new Error("Expected an RPC data string.");
    return result;
  }
  async function word(to: Address, data: Hex, block: string) {
    const result = await rpc("eth_call", [{ to, data }, block]);
    if (!/^0x[0-9a-fA-F]{64}$/.test(result)) throw new Error("Invalid CCTP contract response.");
    return BigInt(result);
  }
  return { rpc, word, read };
}

export type Read = (method: string, params?: unknown[]) => Promise<unknown>;

export const logWindow = 1000n;
type Expected = { address: Address; topics: (Hex | null)[]; data: Hex };

/** A log is only a transaction locator. Its receipt, canonical block and
 * protocol evidence still require independent checks before payment. */
export async function findIndexedEvent(read: Read, expected: Expected, first: bigint, last: bigint) {
  if (first < 1n || last < first || last - first >= logWindow) throw new Error("Invalid bridge log range.");
  const logs = await read("eth_getLogs", [
    {
      address: expected.address,
      topics: expected.topics,
      fromBlock: toHex(first),
      toBlock: toHex(last),
    },
  ]);
  if (!Array.isArray(logs) || logs.length > 1) throw new Error("Expected at most one matching bridge event.");
  if (!logs.length) return;
  const [entry] = logs;
  const topics: unknown = entry?.topics;
  const quantity = /^0x(?:0|[1-9a-f][0-9a-f]{0,15})$/;
  if (
    !record(entry) ||
    entry.removed !== false ||
    typeof entry.transactionHash !== "string" ||
    !isHash(entry.transactionHash) ||
    entry.transactionHash === zeroHash ||
    typeof entry.blockHash !== "string" ||
    !isHash(entry.blockHash) ||
    entry.blockHash === zeroHash ||
    typeof entry.blockNumber !== "string" ||
    !quantity.test(entry.blockNumber) ||
    BigInt(entry.blockNumber) < first ||
    BigInt(entry.blockNumber) > last ||
    typeof entry.logIndex !== "string" ||
    !quantity.test(entry.logIndex) ||
    typeof entry.transactionIndex !== "string" ||
    !quantity.test(entry.transactionIndex) ||
    typeof entry.address !== "string" ||
    entry.address.toLowerCase() !== expected.address.toLowerCase() ||
    !Array.isArray(topics) ||
    topics.length !== expected.topics.length ||
    !expected.topics.every(
      (topic, i) =>
        typeof topics[i] === "string" &&
        (topic === null
          ? /^0x0{24}[0-9a-fA-F]{40}$/.test(topics[i])
          : topics[i].toLowerCase() === topic.toLowerCase()),
    ) ||
    typeof entry.data !== "string" ||
    entry.data.toLowerCase() !== expected.data.toLowerCase()
  )
    throw new Error("Invalid or mismatched bridge event.");
  return {
    hash: entry.transactionHash.toLowerCase() as Hex,
    blockNumber: BigInt(entry.blockNumber),
    blockHash: entry.blockHash,
    index: entry.transactionIndex,
    logIndex: BigInt(entry.logIndex),
  };
}
