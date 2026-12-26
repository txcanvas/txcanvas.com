import { isHash, isHex, toHex, zeroHash, type Address, type Hex } from "viem";
import { check, same, type Receipt } from "./arb-receipts";
import { logWindow, record, type Read } from "./delivery-discovery-rpc";
import { rpcQuantity } from "./diagnostics";

type Search = {
  read: Read;
  address: Address;
  topics: Hex[];
  position?: Hex;
  first: bigint;
  head: bigint;
  transitioned?: (block: bigint) => Promise<boolean>;
};
type Found = {
  hash: Hex;
  blockNumber: bigint;
  blockHash: Hex;
  transactionIndex: bigint;
  logIndex: bigint;
  topics: Hex[];
  data: Hex;
};

// The Outbox puts the position in data, so one window may contain other
// unrelated withdrawals. One retryable can have several scheduled attempts.
async function window(input: Search, start: bigint, end: bigint) {
  const { read, address, topics, position } = input;
  check(start > 0n && end >= start && end - start < logWindow, "Invalid Arbitrum lookup range.");
  const logs = await read("eth_getLogs", [{ address, topics, fromBlock: toHex(start), toBlock: toHex(end) }]);
  check(
    Array.isArray(logs) && logs.length <= 256,
    "Too many Arbitrum execution logs. Supply the destination hash.",
  );
  let found: Found | undefined;
  let previous = 0n,
    index = -1n;
  for (const log of logs) {
    check(
      record(log) &&
        log.removed === false &&
        same(log.address, address) &&
        typeof log.transactionHash === "string" &&
        isHash(log.transactionHash) &&
        log.transactionHash !== zeroHash &&
        typeof log.blockHash === "string" &&
        isHash(log.blockHash) &&
        log.blockHash !== zeroHash &&
        Array.isArray(log.topics) &&
        log.topics.length === 4 &&
        log.topics.every(isHash) &&
        topics.every((t, i) => same((log.topics as Hex[])[i], t)) &&
        isHex(log.data, { strict: true, even: true }) &&
        log.data.length === (position ? 66 : 258),
      "Invalid Arbitrum execution log.",
    );
    const blockNumber = rpcQuantity(log.blockNumber),
      logIndex = rpcQuantity(log.logIndex);
    check(
      blockNumber >= start &&
        blockNumber <= end &&
        (blockNumber > previous || (blockNumber === previous && logIndex > index)),
      "Unexpected Arbitrum execution block or log order.",
    );
    previous = blockNumber;
    index = logIndex;
    if (position && !same(log.data, position)) continue;
    check(!position || !found, "Duplicate Arbitrum Outbox execution.");
    found = {
      hash: log.transactionHash.toLowerCase() as Hex,
      blockNumber,
      blockHash: log.blockHash,
      transactionIndex: rpcQuantity(log.transactionIndex),
      logIndex,
      topics: log.topics,
      data: log.data,
    };
  }
  return found;
}

export async function locateArbEvent(input: Search) {
  const { first, head, transitioned } = input;
  check(first > 0n && head >= first && head < 1n << 64n, "Stale Arbitrum bridge snapshot.");
  const start = head - first >= logWindow ? head - logWindow + 1n : first;
  const recent = await window(input, start, head);
  if (recent || !transitioned || start === first) return recent;
  let lo = first,
    hi = start - 1n;
  for (let i = 0; i < 22 && hi - lo >= logWindow; i++) {
    const mid = (lo + hi) / 2n;
    if (await transitioned(mid)) hi = mid;
    else lo = mid + 1n;
  }
  if (hi - lo >= logWindow) return;
  return window(input, lo, hi);
}

export function checkArbLog(found: Found, receipt: Receipt, log: ReturnType<Receipt["event"]>) {
  check(
    receipt.hash === found.hash &&
      receipt.blockNumber === found.blockNumber &&
      receipt.blockHash === found.blockHash &&
      receipt.transactionIndex === found.transactionIndex &&
      log &&
      log.index === found.logIndex &&
      same(log.data, found.data) &&
      found.topics.every((topic, i) => same(log.topics[i], topic)),
    "The discovered Arbitrum event differs from its receipt.",
  );
}
