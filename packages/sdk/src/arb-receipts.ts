import { parseAddress, type DraftChainId } from "@txcanvas/core";
import { isHash, isHex, toEventSelector, toHex, zeroHash, type Address, type Hex } from "viem";
import { rpcQuantity } from "./diagnostics";
import { receiptRpc, record, type Read } from "./delivery-discovery-rpc";

export type ArbRequest = {
  source: DraftChainId;
  destination: DraftChainId;
  hash: string;
  destinationHash?: string;
  sourceUrl: string;
  destinationUrl: string;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
  historical?: boolean;
};

export const same = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();
export function check(ok: unknown, detail: string): asserts ok {
  if (!ok) throw new Error(detail);
}
function hashOf(value: string) {
  const hash = value.trim().toLowerCase();
  check(isHash(hash) && hash !== zeroHash, "Enter a nonzero 32-byte Arbitrum bridge or transaction hash.");
  return hash;
}

export async function receipt(read: Read, hash: Hex) {
  const tx = await read("eth_getTransactionReceipt", [hash]);
  if (tx === null) return;
  check(
    record(tx) &&
      tx.transactionHash === hash &&
      (tx.status === "0x1" || tx.status === "0x0") &&
      typeof tx.blockHash === "string" &&
      isHash(tx.blockHash) &&
      tx.blockHash !== zeroHash &&
      typeof tx.blockNumber === "string" &&
      rpcQuantity(tx.blockNumber) > 0n &&
      typeof tx.transactionIndex === "string" &&
      rpcQuantity(tx.transactionIndex) < 1_000_000n &&
      typeof tx.from === "string" &&
      typeof tx.to === "string" &&
      Array.isArray(tx.logs) &&
      tx.logs.length <= 256,
    "Invalid Arbitrum bridge receipt.",
  );
  const block = await read("eth_getBlockByNumber", [tx.blockNumber, false]);
  check(
    record(block) &&
      block.hash === tx.blockHash &&
      block.number === tx.blockNumber &&
      Array.isArray(block.transactions) &&
      block.transactions[Number(tx.transactionIndex)] === hash,
    "The Arbitrum bridge receipt is not in the current block.",
  );
  let previous = -1n;
  const logs = tx.logs.map((log) => {
    check(
      record(log) &&
        log.removed === false &&
        log.blockHash === tx.blockHash &&
        log.blockNumber === tx.blockNumber &&
        log.transactionHash === hash &&
        log.transactionIndex === tx.transactionIndex &&
        typeof log.address === "string" &&
        /^0x[a-fA-F0-9]{40}$/.test(log.address) &&
        Array.isArray(log.topics) &&
        log.topics.length <= 4 &&
        log.topics.every(isHash) &&
        isHex(log.data, { strict: true, even: true }) &&
        log.data.length <= 32770,
      "Invalid Arbitrum bridge event.",
    );
    const index = rpcQuantity(log.logIndex);
    check(index > previous, "The Arbitrum bridge event order is inconsistent.");
    previous = index;
    return {
      address: log.address,
      topics: log.topics.map((t: Hex) => t.toLowerCase() as Hex),
      data: log.data.toLowerCase() as Hex,
      index,
    };
  });
  function event(address: Address, signature: string, indexed: number) {
    const selector = toEventSelector(signature);
    const matches = logs.filter((log) => same(log.address, address) && log.topics[0] === selector);
    check(
      matches.length <= 1 && (!matches.length || matches[0].topics.length === indexed + 1),
      "Ambiguous Arbitrum bridge events.",
    );
    return matches[0] as (typeof matches)[number] | undefined;
  }
  const from = parseAddress(tx.from),
    to = parseAddress(tx.to);
  const { blockHash, blockNumber, transactionIndex, type: txType } = tx;
  async function transaction() {
    const result = await read("eth_getTransactionByHash", [hash]);
    check(
      record(result) &&
        result.hash === hash &&
        result.blockHash === blockHash &&
        result.blockNumber === blockNumber &&
        result.transactionIndex === transactionIndex &&
        result.type === txType &&
        same(result.from, from) &&
        same(result.to, to) &&
        isHex(result.input, { strict: true, even: true }) &&
        result.input.length <= 32770,
      "Arbitrum transaction and receipt do not match.",
    );
    return {
      data: result.input.toLowerCase() as Hex,
      value: rpcQuantity(result.value),
      type: result.type,
      ticketId: result.ticketId,
      requestId: result.requestId,
    };
  }
  return {
    event,
    transaction,
    hash,
    to,
    from,
    type: tx.type,
    success: tx.status === "0x1",
    blockNumber: rpcQuantity(tx.blockNumber),
    blockHash,
    transactionIndex: rpcQuantity(transactionIndex),
  };
}
export type Receipt = NonNullable<Awaited<ReturnType<typeof receipt>>>;

export async function arbReaders(input: ArbRequest) {
  input.signal.throwIfAborted();
  check(
    input.offline === false && input.confirmed === true,
    "Confirm the source and destination RPC checks.",
  );
  const { source, destination } = input;
  const hash = hashOf(input.hash),
    target = input.destinationHash?.trim() ? hashOf(input.destinationHash) : undefined;
  const signal = AbortSignal.any([input.signal, AbortSignal.timeout(45_000)]);
  const src = receiptRpc(input.sourceUrl, signal),
    dst = receiptRpc(input.destinationUrl, signal);
  const ids = await Promise.all([src.rpc("eth_chainId"), dst.rpc("eth_chainId")]);
  check(
    ids[0] === toHex(source) && ids[1] === toHex(destination),
    "Unexpected Arbitrum bridge RPC networks.",
  );

  return { hash, target, signal, src, dst };
}
