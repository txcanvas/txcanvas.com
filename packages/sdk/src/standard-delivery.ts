import {
  extractStandardTransfer,
  standardDeliveryRoute,
  standardPayout,
  parseAddress,
  type DraftChainId,
  type StandardTransfer,
} from "@txcanvas/core";
import {
  BaseError,
  concatHex,
  createPublicClient,
  http,
  isHash,
  isHex,
  toEventSelector,
  toFunctionSelector,
  toHex,
  zeroHash,
  type Address,
  type Hex,
  type Log,
  type RpcTransactionReceipt,
} from "viem";
import { rpcQuantity } from "./diagnostics";
import { findIndexedEvent, logWindow, receiptRpc } from "./delivery-discovery-rpc";

type Request = {
  source: DraftChainId;
  destination: DraftChainId;
  hash: string;
  destinationHash?: string;
  sourceUrl: string;
  destinationUrl: string;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
};

export type StandardDelivery = {
  status: "pending" | "delivered" | "failed" | "executed";
  detail: string;
  destinationHash?: Hex;
  sender?: Address;
  recipient?: Address;
  amount?: bigint;
  decimals?: number;
  symbol?: string;
  messageHash?: Hex;
};

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function checkedHash(input: string) {
  const hash = input.trim().toLowerCase();
  check(isHash(hash) && hash !== zeroHash, "Enter a nonzero 32-byte transaction hash.");
  return hash;
}

function checkedLogs(receipt: RpcTransactionReceipt): Log[] {
  check(Array.isArray(receipt.logs) && receipt.logs.length <= 256, "Invalid Standard Bridge receipt.");
  return receipt.logs.map((log) => {
    const logIndex = rpcQuantity(log.logIndex);
    check(
      log.removed === false &&
        log.transactionHash === receipt.transactionHash &&
        log.transactionIndex === receipt.transactionIndex &&
        log.blockHash === receipt.blockHash &&
        log.blockNumber === receipt.blockNumber &&
        logIndex <= BigInt(Number.MAX_SAFE_INTEGER) &&
        typeof log.address === "string" &&
        /^0x[a-fA-F0-9]{40}$/.test(log.address) &&
        Array.isArray(log.topics) &&
        log.topics.length <= 4 &&
        log.topics.every(isHash) &&
        isHex(log.data, { strict: true, even: true }) &&
        log.data.length <= 32770,
      "A Standard Bridge log does not belong to the selected receipt.",
    );
    return {
      address: log.address,
      data: log.data,
      topics: log.topics,
      removed: false,
      blockHash: receipt.blockHash,
      blockNumber: rpcQuantity(receipt.blockNumber),
      transactionHash: receipt.transactionHash,
      transactionIndex: Number(rpcQuantity(receipt.transactionIndex)),
      logIndex: Number(logIndex),
    };
  });
}

function reader(endpoint: string, signal: AbortSignal) {
  const url = URL.canParse(endpoint) ? new URL(endpoint) : undefined;
  check(
    url?.protocol === "https:" && !url.username && !url.password && !url.hash,
    "Check both HTTPS RPC endpoints.",
  );
  const client = createPublicClient({
    ccipRead: false,
    cacheTime: 0,
    transport: http(endpoint, {
      timeout: 20_000,
      retryCount: 0,
      fetchOptions: { signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" },
    }),
  });
  async function read<T>(call: () => Promise<T>) {
    signal.throwIfAborted();
    const result = await call();
    signal.throwIfAborted();
    return result;
  }
  return {
    async network(id: DraftChainId) {
      const chain = await read(() => client.request({ method: "eth_chainId" }));
      check(
        typeof chain === "string" && chain.toLowerCase() === toHex(id),
        "The RPC does not match the selected Standard Bridge network.",
      );
    },
    async receipt(hash: Hex) {
      const tx = await read(() => client.request({ method: "eth_getTransactionReceipt", params: [hash] }));
      if (tx === null) return null;
      check(
        (tx.status === "0x1" || tx.status === "0x0") &&
          isHash(tx.transactionHash) &&
          tx.transactionHash.toLowerCase() === hash &&
          isHash(tx.blockHash) &&
          tx.blockHash !== zeroHash &&
          rpcQuantity(tx.blockNumber) > 0n &&
          rpcQuantity(tx.transactionIndex) < 1_000_000n &&
          tx.to,
        "Invalid Standard Bridge transaction receipt.",
      );
      const logs = checkedLogs(tx);
      const block = await read(() =>
        client.request({ method: "eth_getBlockByNumber", params: [tx.blockNumber, false] }),
      );
      const index = Number(rpcQuantity(tx.transactionIndex));
      check(
        block?.hash === tx.blockHash &&
          block.number === tx.blockNumber &&
          Array.isArray(block.transactions) &&
          typeof block.transactions[index] === "string" &&
          block.transactions[index].toLowerCase() === hash,
        "The current block does not contain the indicated Standard Bridge receipt.",
      );
      return { hash, tx, from: parseAddress(tx.from), to: parseAddress(tx.to), logs };
    },
    async verifyReplay(receipt: RpcTransactionReceipt, data: Hex) {
      const tx = await read(() =>
        client.request({ method: "eth_getTransactionByHash", params: [receipt.transactionHash] }),
      );
      check(
        tx?.hash === receipt.transactionHash &&
          tx.blockNumber === receipt.blockNumber &&
          tx.blockHash === receipt.blockHash &&
          tx.transactionIndex === receipt.transactionIndex &&
          tx.to &&
          receipt.to &&
          parseAddress(tx.to) === parseAddress(receipt.to) &&
          parseAddress(tx.from) === parseAddress(receipt.from) &&
          rpcQuantity(tx.value) === 0n &&
          typeof tx.input === "string" &&
          tx.input.toLowerCase() === data.toLowerCase(),
        "Expected an exact zero-value replay of the original relay message.",
      );
    },
    async head() {
      const block = await read(() => client.request({ method: "eth_blockNumber" }));
      check(rpcQuantity(block) > 0n, "Invalid destination block.");
      return block;
    },
    async state(
      to: Address,
      method: "successfulMessages" | "failedMessages" | "finalizedWithdrawals",
      hash: Hex,
      block: Hex,
    ) {
      const data = concatHex([toFunctionSelector(method + "(bytes32)"), hash]);
      const value = await read(() => client.request({ method: "eth_call", params: [{ to, data }, block] }));
      check(
        value === zeroHash || value === toHex(1n, { size: 32 }),
        "Invalid Standard Bridge contract response.",
      );
      return value !== zeroHash;
    },
  };
}

// A relay succeeds at most once. FailedRelayedMessage is repeatable, so for
// an unsuccessful finalized withdrawal locate the portal's single event instead.
async function locate(
  input: Request,
  transfer: StandardTransfer,
  block: Hex,
  historical: boolean,
  success: boolean,
  failedRelay: boolean,
) {
  const { route, relayHash, withdrawalHash } = transfer;
  const address = success ? route.receivingMessenger : route.l1.portal;
  const key = success ? relayHash : withdrawalHash;
  check(key, "Expected a finalized withdrawal or successful relay.");
  const event = success ? "RelayedMessage(bytes32)" : "WithdrawalFinalized(bytes32,bool)";
  const expected = {
    address,
    topics: [toEventSelector(event), key],
    data: success ? ("0x" as const) : toHex(failedRelay ? 1n : 0n, { size: 32 }),
  };
  const { rpc, read } = receiptRpc(input.destinationUrl, input.signal);
  check(
    (await rpc("eth_chainId")).toLowerCase() === toHex(input.destination),
    "Unexpected destination network during Standard Bridge discovery.",
  );
  const head = BigInt(block);
  const first = head > logWindow ? head - logWindow + 1n : 1n;
  const recent = await findIndexedEvent(read, expected, first, head);
  if (recent) return { ...recent, expected };
  if (!historical || first === 1n) return;
  const method = success ? "successfulMessages(bytes32)" : "finalizedWithdrawals(bytes32)";
  const data = concatHex([toFunctionSelector(method), key]);
  let lo = 1n,
    hi = first - 1n;
  // Historical calls only narrow the second log range. An empty response
  // can predate deployment and is never accepted as current contract state.
  for (let step = 0; step < 22 && hi - lo >= logWindow; step++) {
    const mid = (lo + hi) / 2n;
    const result = await read("eth_call", [{ to: address, data }, toHex(mid)]);
    if (result === "0x" || result === zeroHash) lo = mid + 1n;
    else if (result === toHex(1n, { size: 32 })) hi = mid;
    else throw new Error("Invalid historical Standard Bridge status.");
  }
  if (hi - lo >= logWindow) return;
  const older = await findIndexedEvent(read, expected, lo, hi);
  if (older) return { ...older, expected };
}

type Candidate = NonNullable<Awaited<ReturnType<typeof locate>>> & {
  sourceBlock: Hex;
  transfer: StandardTransfer;
};

async function inspect(input: Request, historical?: boolean, candidate?: Candidate): Promise<StandardDelivery> {
  const { source, destination, signal } = input;
  signal.throwIfAborted();
  check(
    input.offline === false && input.confirmed === true,
    "Go online and confirm both Standard Bridge RPCs first.",
  );
  const route = standardDeliveryRoute(source, destination);
  const hash = checkedHash(input.hash);
  const target = input.destinationHash?.trim() ? checkedHash(input.destinationHash) : undefined;
  const src = reader(input.sourceUrl, signal),
    dst = reader(input.destinationUrl, signal);
  await Promise.all([src.network(source), dst.network(destination)]);
  const origin = await src.receipt(hash);
  if (!origin)
    return {
      status: "pending",
      detail: "No source receipt yet. Check the source network and transaction hash.",
    };
  check(origin.to === route.sendingBridge, "Expected a direct transaction to the paired Standard Bridge.");
  if (origin.tx.status === "0x0") {
    check(origin.logs.length === 0, "Unexpected events on a reverted transaction.");
    return { status: "failed", detail: "The source transaction reverted. It did not initiate a transfer." };
  }
  const transfer = extractStandardTransfer(source, destination, origin.logs);
  const { depositHash, withdrawalHash, relayHash, sender, recipient, amount, symbol, decimals } = transfer;
  check(sender === origin.from, "The sender differs from the source transaction account.");
  if (candidate) {
    check(
      candidate.sourceBlock === origin.tx.blockHash &&
        candidate.transfer.relayHash === relayHash &&
        candidate.transfer.withdrawalHash === withdrawalHash &&
        candidate.transfer.depositHash === depositHash,
      "The source transfer changed during Standard Bridge discovery.",
    );
  }
  const destinationHash = target ?? depositHash;
  const details = {
    sender,
    recipient,
    amount,
    symbol,
    decimals,
    messageHash: withdrawalHash ?? relayHash,
    destinationHash,
  };
  const result = destinationHash ? await dst.receipt(destinationHash) : null;
  if (candidate) {
    const { expected } = candidate;
    const log = result?.logs.find((l) => l.logIndex !== null && BigInt(l.logIndex) === candidate.logIndex);
    check(
      result?.tx.status === "0x1" &&
        result.hash === candidate.hash &&
        result.tx.blockHash === candidate.blockHash &&
        result.tx.blockNumber === toHex(candidate.blockNumber) &&
        result.tx.transactionIndex === candidate.index &&
        log?.address.toLowerCase() === expected.address.toLowerCase() &&
        log.topics.length === expected.topics.length &&
        expected.topics.every((topic, i) => log.topics[i].toLowerCase() === topic.toLowerCase()) &&
        log.data.toLowerCase() === expected.data,
      "The discovered Standard Bridge event no longer matches its receipt.",
    );
  }
  const block = await dst.head();
  check(
    !result || rpcQuantity(block) >= rpcQuantity(result.tx.blockNumber),
    "The destination provider returned a stale snapshot.",
  );
  const success = await dst.state(route.receivingMessenger, "successfulMessages", relayHash, block);
  const finalized = withdrawalHash
    ? await dst.state(route.l1.portal, "finalizedWithdrawals", withdrawalHash, block)
    : undefined;
  check(!success || finalized !== false, "The messenger and portal disagree about finalization.");
  const executed: StandardDelivery = {
    ...details,
    status: "executed",
    detail:
      "The messenger recorded a later or separate success. Enter its transaction hash to verify payment.",
  };
  const discover = async (fallback: StandardDelivery): Promise<StandardDelivery> => {
    if (historical === undefined || (target && !result)) return fallback;
    const failedRelay =
      !success && (await dst.state(route.receivingMessenger, "failedMessages", relayHash, block));
    const found = await locate(input, transfer, block, historical, success, failedRelay);
    if (!found) return fallback;
    // Repeat the chain, source, canonical receipt, contract state and payout
    // checks with discovery disabled. Never use a log as proof of payment.
    const verified = await inspect({ ...input, destinationHash: found.hash }, undefined, {
      ...found,
      sourceBlock: origin.tx.blockHash,
      transfer,
    });
    check(
      verified.destinationHash === found.hash && verified.status === (success ? "delivered" : "failed"),
      "The discovered Standard Bridge receipt conflicts with the current transfer.",
    );
    return verified;
  };
  if (!result) {
    if (success) return discover(executed);
    if (finalized)
      return discover({
        ...details,
        status: "failed",
        detail: "The portal finalized without a successful relay. Check the finalization receipt.",
      });
    return {
      ...details,
      status: "pending",
      detail: route.deposit
        ? "Waiting for the L2 deposit receipt."
        : "Waiting for the Ethereum finalization receipt.",
    };
  }
  const derived = destinationHash === depositHash && route.deposit;
  const replay = !derived && result.to === route.receivingMessenger;
  if (derived) {
    check(
      result.to === route.receivingMessenger && result.from === route.alias && result.tx.type === "0x7e",
      "Expected the derived L2 deposit from the aliased L1 messenger.",
    );
  } else if (replay) {
    check(result.tx.type !== "0x7e", "Expected a direct messenger replay.");
    await dst.verifyReplay(result.tx, transfer.relay);
    check(
      await dst.state(route.receivingMessenger, "failedMessages", relayHash, block),
      "No failed relay was recorded for this replay.",
    );
  } else
    check(
      !route.deposit && result.to === route.l1.portal,
      "The destination hash does not match this deposit or a direct relay replay.",
    );
  if (result.tx.status === "0x0") {
    check((derived || replay) && !result.logs.length, "Supply the successful finalization transaction hash.");
    return success
      ? discover(executed)
      : {
          ...details,
          status: "failed",
          detail: "The destination transaction reverted. Payment was not verified.",
        };
  }
  check(finalized !== false, "The portal has no record of finalizing this withdrawal.");
  const payment = standardPayout(transfer, result.logs, replay);
  if (payment === "delivered") {
    check(success, "The receipt conflicts with current messenger state.");
    return {
      ...details,
      status: "delivered",
      detail: transfer.token
        ? "The relay, bridge finalization and token transfer agree on the asset, recipient and amount."
        : "The matching ETH payment and relay succeeded in the destination receipt.",
    };
  }
  if (success) return discover(executed);
  if (payment === "relay-failed") {
    check(
      await dst.state(route.receivingMessenger, "failedMessages", relayHash, block),
      "Missing failed messenger state.",
    );
  }
  return {
    ...details,
    status: "failed",
    detail:
      payment === "relay-failed"
        ? "The destination messenger reported a failed relay. Payment was not verified."
        : "The portal failed to call the destination messenger.",
  };
}

async function verify(input: Request, historical?: boolean): Promise<StandardDelivery> {
  const snapshot = { ...input };
  try {
    const report = await inspect(snapshot, historical);
    snapshot.signal.throwIfAborted();
    return report;
  } catch (error) {
    snapshot.signal.throwIfAborted();
    if (error instanceof BaseError || error instanceof TypeError || error instanceof RangeError) {
      throw new Error("Could not verify Standard Bridge receipts or state. Check both RPC endpoints.");
    }
    throw error;
  }
}

/** Check only the supplied or locally derived receipt. */
export function verifyStandardDelivery(input: Request): Promise<StandardDelivery> {
  return verify(input);
}

/** One consented history check. Recurring checks can skip historical state lookups. */
export function verifyTrackedStandardDelivery(
  input: Request & { historical?: boolean },
): Promise<StandardDelivery> {
  const signal = AbortSignal.any([input.signal, AbortSignal.timeout(45_000)]);
  return verify({ ...input, signal }, input.historical !== false);
}
