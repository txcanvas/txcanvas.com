import {
  extractStandardTransfer,
  standardDeliveryRoute,
  standardPayout,
  parseAddress,
  type DraftChainId,
} from "@txcanvas/core";
import {
  BaseError,
  concatHex,
  createPublicClient,
  http,
  isHash,
  isHex,
  toFunctionSelector,
  toHex,
  zeroHash,
  type Address,
  type Hex,
  type Log,
  type RpcTransactionReceipt,
} from "viem";
import { rpcQuantity } from "./diagnostics";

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

async function inspect(input: Request): Promise<StandardDelivery> {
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
  if (!result) {
    if (success) return executed;
    if (finalized)
      return {
        ...details,
        status: "failed",
        detail: "The portal finalized without a successful relay. Check the finalization receipt.",
      };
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
      ? executed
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
  if (success) return executed;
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

/** One consented snapshot. Never submits a transaction or starts a timer. */
export async function verifyStandardDelivery(input: Request): Promise<StandardDelivery> {
  const snapshot = { ...input };
  try {
    const report = await inspect(snapshot);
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
