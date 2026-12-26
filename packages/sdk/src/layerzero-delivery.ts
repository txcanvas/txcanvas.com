import {
  buildLayerZeroRetry,
  extractLayerZeroTransfer,
  layerZeroRoute,
  parseAddress,
  verifyLayerZeroDelivery as inspectDelivery,
  type DraftChainId,
  type LayerZeroTransfer,
  type Transaction,
} from "@txcanvas/core";
import {
  BaseError,
  createPublicClient,
  encodeFunctionData,
  http,
  isHash,
  isHex,
  padHex,
  parseAbi,
  toHex,
  zeroHash,
  type Address,
  type Hex,
  type RpcTransactionReceipt,
} from "viem";
import { rpcQuantity } from "./diagnostics";

type Request = {
  source: DraftChainId;
  destination: DraftChainId;
  asset: "ETH" | "USDT0";
  hash: string;
  destinationHash?: string;
  sourceUrl: string;
  destinationUrl: string;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
};

type Retry = "lzReceive" | "retryReceiveToken";

export type LayerZeroDelivery = {
  status: "pending" | "delivered" | "executed" | "ready-to-retry";
  detail: string;
  cached?: boolean;
  guid?: Hex;
  nonce?: bigint;
  sender?: Address;
  recipient?: Address;
  amount?: bigint;
  received?: bigint;
  action?: { kind: Retry; tx: Transaction };
};

const abi = parseAbi([
  "function inboundPayloadHash(address,uint32,bytes32,uint64) view returns (bytes32)",
  "function lazyInboundNonce(address,uint32,bytes32) view returns (uint64)",
  "function inboundNonce(address,uint32,bytes32) view returns (uint64)",
  "function unreceivedTokens(bytes32,uint8) view returns (bytes32)",
  "function peers(uint32) view returns (bytes32)",
  "function stargateImpls(uint16) view returns (address)",
  "function token() view returns (address)",
]);

function check(condition: unknown, detail: string): asserts condition {
  if (!condition) throw new Error(detail);
}

function txHash(value: string) {
  const hash = value.trim().toLowerCase();
  check(isHash(hash) && hash !== zeroHash, "Enter a nonzero 32-byte transaction hash.");
  return hash;
}

function reader(endpoint: string, signal: AbortSignal) {
  const url = URL.canParse(endpoint) ? new URL(endpoint) : undefined;
  check(
    url?.protocol === "https:" && !url.username && !url.password && !url.hash,
    "Check both HTTPS RPC URLs.",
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
  async function read<T>(request: () => Promise<T>) {
    signal.throwIfAborted();
    const result = await request();
    signal.throwIfAborted();
    return result;
  }
  return {
    async verify(chainId: DraftChainId) {
      const reported = await read(() => client.request({ method: "eth_chainId" }));
      check(
        typeof reported === "string" && reported.toLowerCase() === toHex(chainId),
        "Unexpected LayerZero RPC network. Check chain ID " + chainId + ".",
      );
    },
    async receipt(hash: Hex, side: "source" | "destination") {
      const receipt = await read(() =>
        client.request({ method: "eth_getTransactionReceipt", params: [hash] }),
      );
      if (receipt === null) return null;
      if (receipt.status === "0x0" && receipt.transactionHash?.toLowerCase() === hash) {
        throw new Error(
          side === "source"
            ? "The source RPC reports a reverted transaction. No packet can be verified for this hash."
            : "The destination RPC reports a revert. Clear the destination hash to check the original message, or use the receipt that cached the ETH payment.",
        );
      }
      checkReceipt(receipt, hash);
      // Require the receipt to refer to the canonical block at this height and index.
      const block = await read(() =>
        client.request({
          method: "eth_getBlockByNumber",
          params: [receipt.blockNumber, false],
        }),
      );
      const index = Number(rpcQuantity(receipt.transactionIndex));
      const entry = Array.isArray(block?.transactions) ? block.transactions[index] : undefined;
      check(
        block?.hash === receipt.blockHash &&
          block.number === receipt.blockNumber &&
          typeof entry === "string" &&
          entry.toLowerCase() === hash,
        "The receipt does not match the current block. Recheck the transaction.",
      );
      return receipt;
    },
    async verifyPayout(receipt: RpcTransactionReceipt, expected: Transaction) {
      // A standalone Stargate retry has no new PacketDelivered event.
      const tx = await read(() =>
        client.request({
          method: "eth_getTransactionByHash",
          params: [receipt.transactionHash],
        }),
      );
      check(
        tx?.hash === receipt.transactionHash &&
          tx.blockHash === receipt.blockHash &&
          tx.blockNumber === receipt.blockNumber &&
          tx.transactionIndex === receipt.transactionIndex &&
          tx.to &&
          receipt.to &&
          parseAddress(tx.to) === expected.to &&
          parseAddress(receipt.to) === expected.to &&
          parseAddress(tx.from) === parseAddress(receipt.from) &&
          rpcQuantity(tx.value) === 0n &&
          typeof tx.input === "string" &&
          tx.input.toLowerCase() === expected.data.toLowerCase(),
        "The destination payment does not match the direct Stargate retry.",
      );
    },
    async head() {
      const block = await read(() => client.request({ method: "eth_blockNumber" }));
      check(rpcQuantity(block) > 0n, "Invalid destination block.");
      return block;
    },
    async word(to: Address, data: Hex, block: Hex) {
      const response = await read(() =>
        client.request({ method: "eth_call", params: [{ to, data }, block] }),
      );
      check(isHash(response), "Expected a single 32-byte LayerZero contract result.");
      return response.toLowerCase() as Hex;
    },
    async requireCode(to: Address, block: Hex) {
      const code = await read(() => client.request({ method: "eth_getCode", params: [to, block] }));
      check(
        isHex(code, { strict: true, even: true }) && code.length > 2 && !/^0x0+$/.test(code),
        "A required destination contract is missing.",
      );
    },
    async simulate(tx: Transaction) {
      // Check the exact zero-value draft against the latest state, after the
      // snapshot reads. Both contract methods revert on an already consumed retry.
      const { to, data } = tx;
      const result = await read(() =>
        client.request({
          method: "eth_call",
          params: [{ to, data, value: "0x0" }, "latest"],
        }),
      );
      check(result === "0x", "Unexpected LayerZero retry simulation result.");
    },
  };
}

function checkReceipt(receipt: RpcTransactionReceipt, hash: Hex) {
  check(receipt?.status === "0x1", "A successful transaction receipt is required. Check the selected hash.");
  check(
    isHash(receipt.transactionHash) &&
      receipt.transactionHash.toLowerCase() === hash &&
      isHash(receipt.blockHash) &&
      receipt.blockHash !== zeroHash &&
      rpcQuantity(receipt.blockNumber) > 0n &&
      rpcQuantity(receipt.transactionIndex) < 1_000_000n &&
      Array.isArray(receipt.logs) &&
      receipt.logs.length > 0 &&
      receipt.logs.length <= 256,
    "Invalid LayerZero transaction receipt.",
  );
  let previous = -1n;
  for (const log of receipt.logs) {
    const index = rpcQuantity(log.logIndex);
    check(
      log.removed === false &&
        log.blockHash === receipt.blockHash &&
        log.blockNumber === receipt.blockNumber &&
        log.transactionHash === receipt.transactionHash &&
        log.transactionIndex === receipt.transactionIndex &&
        index > previous &&
        typeof log.address === "string" &&
        /^0x[0-9a-fA-F]{40}$/.test(log.address) &&
        Array.isArray(log.topics) &&
        log.topics.length <= 4 &&
        log.topics.every(isHash) &&
        isHex(log.data, { strict: true, even: true }) &&
        log.data.length <= 2 + 16_384 * 2,
      "Inconsistent LayerZero receipt logs.",
    );
    previous = index;
  }
}

type Reader = ReturnType<typeof reader>;

async function stateAt(rpc: Reader, transfer: LayerZeroTransfer, block: Hex) {
  const { source, destination: dst, nonce, guid } = transfer;
  const path = [dst.app, source.eid, padHex(source.app)] as const;
  const payload = await rpc.word(
    dst.endpoint,
    encodeFunctionData({
      abi,
      functionName: "inboundPayloadHash",
      args: [...path, nonce],
    }),
    block,
  );
  const lazy = BigInt(
    await rpc.word(
      dst.endpoint,
      encodeFunctionData({
        abi,
        functionName: "lazyInboundNonce",
        args: path,
      }),
      block,
    ),
  );
  check(lazy < 1n << 64n, "Invalid LayerZero inbound nonce.");
  const cached = dst.pool
    ? await rpc.word(
        dst.pool,
        encodeFunctionData({
          abi,
          functionName: "unreceivedTokens",
          args: [guid, 0],
        }),
        block,
      )
    : zeroHash;
  check(
    payload === zeroHash || payload === transfer.payloadHash,
    "The endpoint holds a different or invalidated payload. A retry is unavailable.",
  );
  const cleared = payload === zeroHash && lazy >= nonce;
  check(
    cached === zeroHash || (cleared && cached === transfer.cacheHash),
    "The destination cache does not match the cleared ETH packet.",
  );
  // A verified message can be executed out of order only if all missing
  // earlier nonces have already been verified.
  let gap = false;
  if (payload !== zeroHash && nonce > lazy + 1n) {
    const contiguous = BigInt(
      await rpc.word(
        dst.endpoint,
        encodeFunctionData({
          abi,
          functionName: "inboundNonce",
          args: path,
        }),
        block,
      ),
    );
    check(contiguous >= lazy && contiguous < 1n << 64n, "Invalid contiguous inbound nonce.");
    gap = contiguous < nonce;
  }
  return { payload, cached, cleared, gap };
}

async function prepareRetry(
  rpc: Reader,
  transfer: LayerZeroTransfer,
  block: Hex,
  kind: Retry,
  hash: Hex,
): Promise<LayerZeroDelivery["action"]> {
  const { source, destination: dst } = transfer;
  const tx = buildLayerZeroRetry({ transfer, kind, hash });
  check(
    tx.value === 0n && tx.to === (kind === "lzReceive" ? dst.endpoint : dst.pool),
    "Unexpected LayerZero retry transaction.",
  );
  await rpc.requireCode(tx.to, block);
  if (kind === "lzReceive") {
    await rpc.requireCode(dst.app, block);
    const peer = await rpc.word(
      dst.app,
      encodeFunctionData({
        abi,
        functionName: "peers",
        args: [source.eid],
      }),
      block,
    );
    check(
      peer === padHex(source.app).toLowerCase(),
      "The destination application has a different LayerZero peer.",
    );
    if (dst.pool) {
      const pool = await rpc.word(
        dst.app,
        encodeFunctionData({
          abi,
          functionName: "stargateImpls",
          args: [13],
        }),
        block,
      );
      check(pool === padHex(dst.pool).toLowerCase(), "The registered Stargate ETH pool does not match.");
      await rpc.requireCode(dst.pool, block);
    }
  }
  const token = await rpc.word(
    dst.pool ?? dst.app,
    encodeFunctionData({ abi, functionName: "token" }),
    block,
  );
  check(token === (dst.token ? padHex(dst.token).toLowerCase() : zeroHash), "Destination asset mismatch.");
  if (dst.token) await rpc.requireCode(dst.token, block);
  await rpc.simulate(tx);
  return { kind, tx };
}

async function inspect(input: Request): Promise<LayerZeroDelivery> {
  const { source, destination, asset, signal } = input;
  signal.throwIfAborted();
  check(
    input.offline === false && input.confirmed === true,
    "Confirm both RPC endpoints before checking delivery.",
  );
  const route = layerZeroRoute({ source, destination, asset });
  const hash = txHash(input.hash);
  const destinationHash = input.destinationHash?.trim() ? txHash(input.destinationHash) : undefined;
  const src = reader(input.sourceUrl, signal);
  const dst = reader(input.destinationUrl, signal);
  // Do not disclose either hash or any address before verifying both networks.
  await Promise.all([src.verify(source), dst.verify(destination)]);
  const sent = await src.receipt(hash, "source");
  if (!sent) return { status: "pending", detail: "No source receipt found. Check the network and hash." };
  check(
    sent.to && parseAddress(sent.to) === (route.source.pool ?? route.source.app),
    "Expected a direct transfer through the selected source bridge contract.",
  );
  const transfer = extractLayerZeroTransfer({ source, destination, asset, logs: sent.logs });
  const { sender, recipient, guid, nonce, amount, received } = transfer;
  check(parseAddress(sent.from) === sender, "The source account does not match the send event.");
  const info = { sender, recipient, guid, nonce, amount, received };

  const receipt = destinationHash ? await dst.receipt(destinationHash, "destination") : null;
  if (destinationHash && !receipt) {
    return {
      ...info,
      status: "pending",
      detail: "No receipt found for the supplied destination transaction.",
    };
  }
  const evidence = receipt ? inspectDelivery({ transfer, logs: receipt.logs }) : undefined;
  if (receipt && evidence?.kind === "delivered" && evidence.retry) {
    check(transfer.cacheHash, "Expected a Stargate retry.");
    const expected = buildLayerZeroRetry({ transfer, kind: "retryReceiveToken", hash: transfer.cacheHash });
    await dst.verifyPayout(receipt, expected);
  }
  const block = await dst.head();
  check(!receipt || rpcQuantity(block) >= rpcQuantity(receipt.blockNumber), "Stale destination RPC block.");
  const { payload, cached, cleared, gap } = await stateAt(dst, transfer, block);
  if (evidence?.kind === "delivered") {
    check(cleared && cached === zeroHash, "Destination events conflict with current LayerZero state.");
    return {
      ...info,
      status: "delivered",
      detail:
        asset === "ETH"
          ? "The destination pool reported a successful ETH payout. No matching payment remains cached."
          : transfer.destination.chainId === 1
            ? "The Ethereum adapter released the matching USDT to the recipient."
            : "The destination OFT and USDT0 mint events match the transfer.",
    };
  }
  if (evidence?.kind === "cached") {
    check(cleared, "The cached transfer has no matching cleared endpoint nonce.");
    if (cached !== zeroHash) {
      const action = await prepareRetry(dst, transfer, block, "retryReceiveToken", cached);
      return {
        ...info,
        status: "ready-to-retry",
        action,
        detail: "Stargate cached the ETH payout. The direct payment retry simulated successfully.",
      };
    }
  }
  if (cached !== zeroHash) {
    return {
      ...info,
      status: "pending",
      cached:true,
      detail:
        "An ETH payment is cached. Provide the destination transaction that recorded the failed payout.",
    };
  }
  if (cleared) {
    return {
      ...info,
      status: "executed",
      detail:
        "The endpoint has cleared or skipped this nonce. Supply the successful destination or retry hash to check payment.",
    };
  }
  if (payload === zeroHash || gap) {
    return {
      ...info,
      status: "pending",
      detail: gap
        ? "Earlier messages on this pathway still require verification."
        : "The destination endpoint has no verified payload for this nonce yet.",
    };
  }
  // LzReceiveAlert can be emitted by anyone. Only current endpoint storage
  // and a successful simulation authorize presenting the exact retry draft.
  const action = await prepareRetry(dst, transfer, block, "lzReceive", payload);
  return {
    ...info,
    status: "ready-to-retry",
    action,
    detail:
      "The verified message is executable. An executor may still relay it. Check the payment receipt after execution.",
  };
}

/** Verifies on-chain evidence only. No explorer requests, polling, wallet or broadcast. */
export async function verifyLayerZeroDelivery(input: Request): Promise<LayerZeroDelivery> {
  const snapshot = { ...input };
  try {
    const report = await inspect(snapshot);
    snapshot.signal.throwIfAborted();
    return report;
  } catch (error) {
    snapshot.signal.throwIfAborted();
    if (error instanceof BaseError || error instanceof TypeError || error instanceof RangeError) {
      throw new Error(
        "Could not verify the LayerZero receipts, contract state or retry simulation. Check both RPCs.",
      );
    }
    throw error;
  }
}
