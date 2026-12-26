import {
  arbGateways,
  arbTokenPairs,
  BRIDGE_ROUTES,
  buildArbTokenDeposit,
  buildArbTokenWithdrawal,
  parseAddress,
  type ArbRetryableFees,
  type BridgeTokenPair,
} from "@txcanvas/core";
import {
  createPublicClient,
  decodeAbiParameters,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  formatGwei,
  http,
  parseAbi,
  parseAbiParameters,
  size,
  toHex,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from "viem";
import { arbitrum, mainnet } from "viem/chains";

const gatewayAbi = parseAbi([
  "function getGateway(address) view returns (address)",
  "function calculateL2TokenAddress(address) view returns (address)",
  "function getOutboundCalldata(address,address,address,uint256,bytes) view returns (bytes)",
  "function finalizeInboundTransfer(address,address,address,uint256,bytes) payable",
  "function l1Address() view returns (address)",
  "function decimals() view returns (uint8)",
]);
const inboxAbi = parseAbi([
  "function calculateRetryableSubmissionFee(uint256,uint256) view returns (uint256)",
]);
const nodeAbi = parseAbi([
  "function estimateRetryableTicket(address,uint256,address,uint256,address,address,bytes)",
]);
const nodeInterface = "0x00000000000000000000000000000000000000c8";
const inbox = BRIDGE_ROUTES[1].arbitrum.bridge;
const simulationDeposit = 10n ** 18n;

export class BridgeReadError extends Error {}
const same = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

/** Internal helper for already chain-checked clients. Never rely on just the default gateway. */
export async function verifyArbPair(
  l1: PublicClient,
  l2: PublicClient,
  pair: BridgeTokenPair,
  signal: AbortSignal,
  snapshots?: { l1: bigint; l2: bigint },
): Promise<void> {
  signal.throwIfAborted();
  const registered = arbTokenPairs.find(
    (item) =>
      item.symbol === pair.symbol &&
      item.l1Symbol === pair.l1Symbol &&
      item.decimals === pair.decimals &&
      same(item.l1, pair.l1) &&
      same(item.l2, pair.l2),
  );
  if (!registered) throw new BridgeReadError("Unsupported Arbitrum One standard gateway pair.");
  async function check(client: PublicClient, router: Address, gateway: Address, blockNumber?: bigint) {
    const args = [pair.l1] as const;
    const [selected, token] = await Promise.all([
      client.readContract({
        abi: gatewayAbi,
        address: router,
        functionName: "getGateway",
        args,
        blockNumber,
      }),
      client.readContract({
        abi: gatewayAbi,
        address: gateway,
        functionName: "calculateL2TokenAddress",
        args,
        blockNumber,
      }),
    ]);
    if (!same(selected, gateway) || !same(token, pair.l2)) {
      throw new BridgeReadError("The current gateway or token mapping differs from this Arbitrum One route.");
    }
  }
  await Promise.all([
    check(l1, arbGateways.l1Router, arbGateways.l1, snapshots?.l1),
    check(l2, arbGateways.l2Router, arbGateways.l2, snapshots?.l2),
  ]);
  signal.throwIfAborted();
}

type EstimateInput = {
  pair: BridgeTokenPair;
  sender: string;
  recipient: string;
  amount: bigint;
  l1Url: string;
  l2Url: string;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
};

export async function checkedBridgeClient(
  chain: Chain,
  url: string,
  signal: AbortSignal,
): Promise<PublicClient> {
  const client = createPublicClient({
    chain,
    cacheTime: 0,
    ccipRead: false,
    transport: http(url, {
      retryCount: 0,
      timeout: 20_000,
      fetchOptions: { signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" },
    }),
  });
  const id = await client.request({ method: "eth_chainId" });
  if (id !== toHex(chain.id)) throw new BridgeReadError("The RPC did not report chain ID " + chain.id + ".");
  return client;
}

// Do not send arbitrary L1 provider data to the L2 estimator. Restrict the inner
// call to this transfer and to the standard gateway's empty post-transfer hook.
function checkOutbound(
  data: Hex,
  token: BridgeTokenPair,
  sender: Address,
  recipient: Address,
  amount: bigint,
) {
  const error = "The gateway returned unexpected retryable calldata.";
  if (data.length > 16386) throw new BridgeReadError(error);
  const call = decodeFunctionData({ abi: gatewayAbi, data });
  if (call.functionName !== "finalizeInboundTransfer") throw new BridgeReadError(error);
  const [l1Token, from, to, units, extra] = call.args;
  if (
    !same(l1Token, token.l1) ||
    !same(from, sender) ||
    !same(to, recipient) ||
    units !== amount ||
    !same(data, encodeFunctionData({ abi: gatewayAbi, functionName: call.functionName, args: call.args }))
  ) {
    throw new BridgeReadError(error);
  }
  const fields = parseAbiParameters("bytes,bytes");
  const [deploy, hook] = decodeAbiParameters(fields, extra);
  const metadata = parseAbiParameters("bytes,bytes,bytes");
  const parts = decodeAbiParameters(metadata, deploy);
  if (
    hook !== "0x" ||
    !same(extra, encodeAbiParameters(fields, [deploy, hook])) ||
    !same(deploy, encodeAbiParameters(metadata, parts)) ||
    !same(parts[2], toHex(token.decimals, { size: 32 }))
  ) {
    throw new BridgeReadError(error);
  }
}

/** Estimate the real bridge payload without transferring tokens or requesting an allowance. */
export async function suggestArbFees(request: EstimateInput): Promise<ArbRetryableFees> {
  const { signal, offline, confirmed, amount, l1Url, l2Url } = request;
  signal.throwIfAborted();
  if (offline !== false || confirmed !== true || !l1Url.trim() || !l2Url.trim()) {
    throw new Error("Confirm online access to both Ethereum and Arbitrum One RPC endpoints.");
  }
  const pair = { ...request.pair };
  const sender = parseAddress(request.sender);
  const recipient = parseAddress(request.recipient);
  // Validate the same token, amount and recipient bounds as the offline editor.
  buildArbTokenWithdrawal({ pair, amount, recipient });
  try {
    const [l1, l2] = await Promise.all([
      checkedBridgeClient(mainnet, l1Url, signal),
      checkedBridgeClient(arbitrum, l2Url, signal),
    ]);
    signal.throwIfAborted();
    const [block, l2Block] = await Promise.all([l1.getBlock({ blockTag: "latest" }), l2.getBlockNumber()]);
    const { number: l1Block, baseFeePerGas } = block;
    if (l1Block <= 0n || l2Block <= 0n || !baseFeePerGas || baseFeePerGas < 0n) {
      throw new BridgeReadError("The Ethereum base fee or a network block number is unavailable.");
    }
    signal.throwIfAborted();
    await verifyArbPair(l1, l2, pair, signal, { l1: l1Block, l2: l2Block });
    const l2Token = { address: pair.l2, abi: gatewayAbi, blockNumber: l2Block };
    const [token, decimals, senderCode, recipientCode] = await Promise.all([
      l2.readContract({ ...l2Token, functionName: "l1Address" }),
      l2.readContract({ ...l2Token, functionName: "decimals" }),
      l1.request({ method: "eth_getCode", params: [sender, toHex(l1Block)] }),
      l1.request({ method: "eth_getCode", params: [recipient, toHex(l1Block)] }),
    ]);
    if (!same(token, pair.l1) || decimals !== pair.decimals)
      throw new BridgeReadError("The L2 token identity or decimals changed.");
    if (senderCode !== "0x" || recipientCode !== "0x") {
      throw new BridgeReadError(
        "Fee suggestions require a sender and recipient without L1 code. Review refund aliasing independently.",
      );
    }
    signal.throwIfAborted();
    const data = await l1.readContract({
      address: arbGateways.l1,
      abi: gatewayAbi,
      functionName: "getOutboundCalldata",
      args: [pair.l1, sender, recipient, amount, "0x"],
      blockNumber: l1Block,
    });
    checkOutbound(data, pair, sender, recipient, amount);
    signal.throwIfAborted();
    const length = BigInt(size(data));
    // The six-argument router route uses the recipient for excess fees and the
    // original sender for cancellation. The retryable itself carries zero ETH.
    const estimate = encodeFunctionData({
      abi: nodeAbi,
      functionName: "estimateRetryableTicket",
      args: [arbGateways.l1, simulationDeposit, arbGateways.l2, 0n, recipient, sender, data],
    });
    const [submission, gasPrice, gasLimit] = await Promise.all([
      l1.readContract({
        address: inbox,
        abi: inboxAbi,
        functionName: "calculateRetryableSubmissionFee",
        args: [length, baseFeePerGas],
        blockNumber: l1Block,
      }),
      l2.getGasPrice(),
      l2.estimateGas({ to: nodeInterface, data: estimate }),
    ]);
    signal.throwIfAborted();
    if (submission !== (1400n + length * 6n) * baseFeePerGas || gasPrice <= 0n || gasLimit < 21000n) {
      throw new BridgeReadError("Check the Inbox submission fee and Arbitrum gas estimate.");
    }
    // Match the official SDK's +300% submission and +500% execution price buffers.
    const fees = {
      gasLimit: String(gasLimit),
      maxFeeGwei: formatGwei(gasPrice * 6n),
      maxSubmissionCostWei: String(submission * 4n),
    };
    if (buildArbTokenDeposit({ pair, amount, recipient, fees }).maxCost > simulationDeposit) {
      throw new BridgeReadError(
        "The suggested ticket cost exceeds the simulated deposit. Check fees independently.",
      );
    }
    return fees;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof BridgeReadError) throw error;
    throw new Error(
      "Could not verify the Arbitrum gateway and retryable estimate. Check both RPC endpoints.",
    );
  }
}
