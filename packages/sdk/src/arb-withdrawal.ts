import {
  chainRegistry,
  arbGateways,
  arbTokenPairs,
  buildArbTokenWithdrawal,
  buildBridgeWithdrawal,
  parseAddress,
  type DraftChainId,
} from "@txcanvas/core";
import {
  concatHex,
  custom,
  createPublicClient,
  decodeFunctionData,
  padHex,
  type PublicClient,
  type Chain,
  decodeEventLog,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  formatEther,
  getAddress,
  isHash,
  keccak256,
  parseAbi,
  parseAbiItem,
  parseAbiParameters,
  toEventSelector,
  toHex,
  zeroAddress,
  zeroHash,
  type Address,
  type Hex,
  type RpcTransactionReceipt,
} from "viem";
import { arbReaders, receipt, same, type ArbRequest } from "./arb-receipts";
import { locateArbEvent, checkArbLog } from "./arb-discovery";
import type { Read } from "./delivery-discovery-rpc";
import { verifyArbPair } from "./arb-gas";
import { rpcQuantity } from "./diagnostics";
import type { WithdrawalInput, WithdrawalReport } from "./withdrawal-shared";

// Official Nitro deployments and ABI references are listed in docs/arbitrum-claims.md.
const networks = {
  42161: {
    parent: 1,
    rollup: getAddress("0x4dceb440657f21083db8add07665f8ddbe1dcfc0"),
    outbox: getAddress("0x0b9857ae2d4a3dbe74ffe1d7df045bb7f96e4840"),
  },
  421614: {
    parent: 11155111,
    rollup: getAddress("0x042b2e6c5e99d4c521bd49beed5e99651d9b0cf4"),
    outbox: getAddress("0x65f07c7d521164a4d5dac6eb8fac8da067a3b78f"),
  },
} as const;

export function arbitrumOutbox(chainId: DraftChainId): Address | undefined {
  if (chainId === 42161 || chainId === 421614) return networks[chainId].outbox;
}

const arbSys = "0x0000000000000000000000000000000000000064";
const uint64Limit = 1n << 64n;
const nodeInterface = getAddress("0x00000000000000000000000000000000000000c8");
const sent = parseAbiItem(
  "event L2ToL1Tx(address caller, address indexed destination, uint256 indexed hash, uint256 indexed position, uint256 arbBlockNum, uint256 ethBlockNum, uint256 timestamp, uint256 callvalue, bytes data)",
);
const initiated = parseAbiItem(
  "event WithdrawalInitiated(address l1Token, address indexed sender, address indexed recipient, uint256 indexed messageIndex, uint256 exitNum, uint256 amount)",
);
const gatewayAbi = parseAbi([
  "function finalizeInboundTransfer(address token, address sender, address recipient, uint256 amount, bytes data) payable",
  "function getExternalCall(uint256 exitNum, address initialDestination, bytes initialData) view returns (address target, bytes data)",
  "function l1Address() view returns (address)",
]);
const assertionCreated = parseAbiItem([
  "struct GlobalState { bytes32[2] bytes32Vals; uint64[2] u64Vals; }",
  "struct AssertionState { GlobalState globalState; uint8 machineStatus; bytes32 endHistoryRoot; }",
  "struct ConfigData { bytes32 wasmModuleRoot; uint256 requiredStake; address challengeManager; uint64 confirmPeriodBlocks; uint64 nextInboxPosition; }",
  "struct BeforeStateData { bytes32 prevPrevAssertionHash; bytes32 sequencerBatchAcc; ConfigData configData; }",
  "struct AssertionInputs { BeforeStateData beforeStateData; AssertionState beforeState; AssertionState afterState; }",
  "event AssertionCreated(bytes32 indexed assertionHash, bytes32 indexed parentAssertionHash, AssertionInputs assertion, bytes32 afterInboxBatchAcc, uint256 inboxMaxCount, bytes32 wasmModuleRoot, uint256 requiredStake, address challengeManager, uint64 confirmPeriodBlocks)",
]);
const rollupAbi = parseAbi([
  "struct AssertionNode { uint64 firstChildBlock; uint64 secondChildBlock; uint64 createdAtBlock; bool isFirstChild; uint8 status; bytes32 configHash; }",
  "function latestConfirmed() view returns (bytes32)",
  "function getAssertion(bytes32) view returns (AssertionNode)",
]);
const outboxAbi = parseAbi([
  "function roots(bytes32) view returns (bytes32)",
  "function isSpent(uint256) view returns (bool)",
  "function executeTransaction(bytes32[] proof, uint256 index, address l2Sender, address to, uint256 l2Block, uint256 l1Block, uint256 l2Timestamp, uint256 value, bytes data)",
]);
const nodeAbi = parseAbi([
  "function constructOutboxProof(uint64 size, uint64 leaf) view returns (bytes32 send, bytes32 root, bytes32[] proof)",
]);

class VerificationError extends Error {}

function verify(ok: unknown, detail: string): asserts ok {
  if (!ok) throw new VerificationError(detail);
}

function active(signal: AbortSignal) {
  verify(!signal.aborted, "Withdrawal check cancelled.");
}

function receiptLog(receipt: RpcTransactionReceipt, emitter: Address, topic: Hex, topicCount = 4) {
  const events = receipt.logs.filter(
    (log) => log.address.toLowerCase() === emitter.toLowerCase() && log.topics[0]?.toLowerCase() === topic,
  );
  verify(events.length === 1, "A required Arbitrum withdrawal event is missing or duplicated.");
  const log = events[0];
  verify(
    log.removed === false &&
      log.blockHash === receipt.blockHash &&
      log.blockNumber === receipt.blockNumber &&
      log.transactionHash === receipt.transactionHash &&
      log.transactionIndex === receipt.transactionIndex &&
      log.topics.length === topicCount &&
      log.topics.every(isHash) &&
      log.data.length <= 2 + 544 * 2,
    "Unexpected withdrawal event or receipt metadata.",
  );
  return log;
}

type ReceiptLog = RpcTransactionReceipt["logs"][number];

function verifyFields(log: ReceiptLog, indexed: (Address | bigint)[], data: Hex) {
  verify(
    indexed.every((value, i) => log.topics[i + 1]?.toLowerCase() === toHex(BigInt(value), { size: 32 })) &&
      log.data.toLowerCase() === data.toLowerCase(),
    "Withdrawal event fields do not match the expected transfer.",
  );
}

function tokenWithdrawal(
  receipt: RpcTransactionReceipt,
  sender: Address,
  message: ReceiptLog,
  position: bigint,
  data: Hex,
) {
  const exit = receiptLog(receipt, arbGateways.l2, toEventSelector(initiated));
  verify(exit.data.length === 2 + 96 * 2, "Invalid token withdrawal event.");
  const { args } = decodeEventLog({ abi: [initiated], topics: exit.topics, data: exit.data, strict: true });
  const pair = arbTokenPairs.find((asset) => asset.l1 === args.l1Token);
  verify(pair && args.amount > 0n, "Unsupported Arbitrum token or invalid withdrawal amount.");
  const { amount, exitNum } = args;
  const recipient = parseAddress(args.recipient);
  verifyFields(
    exit,
    [sender, recipient, position],
    encodeAbiParameters(parseAbiParameters("address,uint256,uint256"), [pair.l1, exitNum, amount]),
  );

  // The exit counter and the global Outbox message index are separate values.
  const payload = encodeFunctionData({
    abi: gatewayAbi,
    functionName: "finalizeInboundTransfer",
    args: [
      pair.l1,
      sender,
      recipient,
      amount,
      encodeAbiParameters(parseAbiParameters("uint256,bytes"), [exitNum, "0x"]),
    ],
  });
  verify(
    data.toLowerCase() === payload.toLowerCase(),
    "The token message is not the expected gateway finalization with an empty hook.",
  );
  const routed = receiptLog(
    receipt,
    arbGateways.l2Router,
    toEventSelector("TransferRouted(address,address,address,address)"),
  );
  const burn = receiptLog(receipt, pair.l2, toEventSelector("Transfer(address,address,uint256)"), 3);
  const forwarded = receiptLog(
    receipt,
    arbGateways.l2,
    toEventSelector("TxToL1(address,address,uint256,bytes)"),
  );
  verifyFields(
    routed,
    [pair.l1, sender, recipient],
    encodeAbiParameters(parseAbiParameters("address"), [arbGateways.l2]),
  );
  verifyFields(burn, [sender, zeroAddress], toHex(amount, { size: 32 }));
  verifyFields(
    forwarded,
    [sender, arbGateways.l1, position],
    encodeAbiParameters(parseAbiParameters("bytes"), [payload]),
  );
  const order = [routed, burn, message, forwarded, exit].map((log) => rpcQuantity(log.logIndex));
  verify(
    order.every((index, i) => !i || index > order[i - 1]),
    "Inconsistent gateway event order.",
  );
  const tx = buildArbTokenWithdrawal({ pair, recipient, amount });
  return { tx, amount, recipient, token: { pair, exitNum } };
}

function withdrawalEvent(receipt: RpcTransactionReceipt, chainId: DraftChainId) {
  const log = receiptLog(receipt, arbSys, toEventSelector(sent));
  const { args } = decodeEventLog({ abi: [sent], topics: log.topics, data: log.data, strict: true });
  const { caller, destination, arbBlockNum, ethBlockNum, timestamp, callvalue, position, data } = args;
  const sender = parseAddress(receipt.from);
  const eventData = encodeAbiParameters(
    parseAbiParameters("address, uint256, uint256, uint256, uint256, bytes"),
    [caller, arbBlockNum, ethBlockNum, timestamp, callvalue, data],
  );
  verifyFields(log, [destination, args.hash, position], eventData);
  verify(
    position < uint64Limit &&
      arbBlockNum === rpcQuantity(receipt.blockNumber) &&
      ethBlockNum > 0n &&
      timestamp > 0n,
    "Unexpected Arbitrum withdrawal index or block metadata.",
  );

  // Keep the user's transfer distinct from the proven message between gateway contracts.
  const transfer = (() => {
    if (receipt.to === arbSys) {
      verify(
        sender === caller && data === "0x" && callvalue > 0n,
        "Expected a direct ETH withdrawal with no message.",
      );
      const recipient = parseAddress(destination);
      const { tx } = buildBridgeWithdrawal({
        chainId,
        amount: formatEther(callvalue),
        recipient,
        minGasLimit: "",
      });
      return { tx, amount: callvalue, recipient, token: undefined };
    }
    verify(
      chainId === 42161 && caller === arbGateways.l2 && destination === arbGateways.l1 && callvalue === 0n,
      "Expected the official Arbitrum One standard ERC-20 gateways and zero ETH.",
    );
    return tokenWithdrawal(receipt, sender, log, position, data);
  })();
  const messageHash = keccak256(
    encodePacked(
      ["address", "address", "uint256", "uint256", "uint256", "uint256", "bytes"],
      [caller, destination, arbBlockNum, ethBlockNum, timestamp, callvalue, data],
    ),
  );
  verify(BigInt(messageHash) === args.hash, "The withdrawal message hash does not match the event.");
  return {
    ...transfer,
    sender,
    caller,
    destination,
    callvalue,
    data,
    position,
    arbBlockNum,
    ethBlockNum,
    timestamp,
    messageHash,
  };
}

async function verifyTokenExit(
  input: WithdrawalInput,
  blockNumber: bigint,
  event: ReturnType<typeof withdrawalEvent>,
) {
  if (!event.token) return;
  const { pair, exitNum } = event.token;
  const { l1, l2, signal } = input;
  const latestL2 = rpcQuantity(await l2.request({ method: "eth_blockNumber" }));
  active(signal);
  verify(latestL2 >= event.arbBlockNum, "Stale Arbitrum gateway snapshot.");
  // Standard gateway exits can be reassigned on L1. Check the effective payout at the
  // same block as the confirmed assertion and spent flag, even when the hook is empty.
  const [original, [payout, hook]] = await Promise.all([
    l2.readContract({ address: pair.l2, abi: gatewayAbi, functionName: "l1Address", blockNumber: latestL2 }),
    l1.readContract({
      address: arbGateways.l1,
      abi: gatewayAbi,
      functionName: "getExternalCall",
      args: [exitNum, event.recipient, "0x"],
      blockNumber,
    }),
    verifyArbPair(l1, l2, pair, signal, { l1: blockNumber, l2: latestL2 }),
  ]);
  active(signal);
  verify(original === pair.l1, "The Arbitrum token reports a different Ethereum token.");
  verify(
    payout === event.recipient && hook === "0x",
    "The gateway exit was redirected or has unexpected call data. Verify the payout independently.",
  );
}

async function verifyOrigin(input: WithdrawalInput, receipt: RpcTransactionReceipt) {
  const { chainId, l2, signal, hash } = input;
  const event = withdrawalEvent(receipt, chainId);
  const { tx, sender, timestamp, ethBlockNum } = event;
  const [source, block] = await Promise.all([
    l2.request({ method: "eth_getTransactionByHash", params: [hash] }),
    l2.request({ method: "eth_getBlockByNumber", params: [receipt.blockNumber, false] }),
  ]);
  active(signal);
  verify(
    source &&
      source.hash === receipt.transactionHash &&
      source.blockHash === receipt.blockHash &&
      source.blockNumber === receipt.blockNumber &&
      source.transactionIndex === receipt.transactionIndex &&
      rpcQuantity(source.chainId) === BigInt(chainId) &&
      source.to &&
      parseAddress(source.to) === tx.to &&
      parseAddress(source.from) === sender &&
      rpcQuantity(source.value) === tx.value &&
      source.input.toLowerCase() === tx.data.toLowerCase(),
    "The source transaction does not match the expected bridge withdrawal.",
  );
  const index = rpcQuantity(receipt.transactionIndex);
  verify(
    block &&
      block.hash === receipt.blockHash &&
      block.number === receipt.blockNumber &&
      rpcQuantity(block.timestamp) === timestamp &&
      index < BigInt(block.transactions.length) &&
      block.transactions[Number(index)] === receipt.transactionHash &&
      "l1BlockNumber" in block &&
      rpcQuantity(block.l1BlockNumber) === ethBlockNum,
    "The withdrawal does not match its Arbitrum block.",
  );
  return event;
}

type Network = (typeof networks)[keyof typeof networks];

async function confirmedRoot(input: WithdrawalInput, network: Network) {
  const { l1, l2, signal } = input;
  const blockNumber = rpcQuantity(await l1.request({ method: "eth_blockNumber" }));
  active(signal);
  const config = { address: network.rollup, abi: rollupAbi, blockNumber };
  const assertionHash = await l1.readContract({ ...config, functionName: "latestConfirmed" });
  active(signal);
  verify(isHash(assertionHash) && assertionHash !== zeroHash, "No confirmed Arbitrum assertion found.");
  const assertion = await l1.readContract({ ...config, functionName: "getAssertion", args: [assertionHash] });
  active(signal);
  const created = assertion.createdAtBlock;
  verify(
    assertion.status === 2 && created > 0n && created <= blockNumber,
    "The rollup did not return a confirmed assertion.",
  );
  // Query a single creation block, independent of the age of the withdrawal or challenge period.
  const logs = await l1.getLogs({
    address: network.rollup,
    event: assertionCreated,
    args: { assertionHash },
    fromBlock: created,
    toBlock: created,
    strict: true,
  });
  active(signal);
  const log = logs[0];
  verify(
    logs.length === 1 &&
      !log.removed &&
      getAddress(log.address) === network.rollup &&
      log.blockNumber === created &&
      log.args.assertionHash === assertionHash,
    "Could not identify the confirmed assertion's creation event.",
  );
  const [blockHash, root] = log.args.assertion.afterState.globalState.bytes32Vals;
  verify(blockHash !== zeroHash && root !== zeroHash, "The confirmed assertion is missing a send root.");
  const [registered, block] = await Promise.all([
    l1.readContract({
      address: network.outbox,
      abi: outboxAbi,
      functionName: "roots",
      args: [root],
      blockNumber,
    }),
    l2.request({ method: "eth_getBlockByHash", params: [blockHash, false] }),
  ]);
  active(signal);
  verify(
    registered === blockHash &&
      block?.hash === blockHash &&
      "sendRoot" in block &&
      block.sendRoot === root &&
      "sendCount" in block,
    "The confirmed assertion, Outbox root and Arbitrum block do not agree.",
  );
  const size = rpcQuantity(block.sendCount);
  verify(size < uint64Limit, "Invalid Arbitrum send count.");
  return { root, size, blockNumber, confirmedBlock: rpcQuantity(block.number), assertionHash };
}

// Match AbsOutbox.calculateMerkleRoot. The leaf has one more hash than the message.
function proofRoot(messageHash: Hex, position: bigint, size: bigint, proof: readonly Hex[]) {
  const depth = size === 1n ? 0 : (size - 1n).toString(2).length;
  verify(proof.length === depth && proof.every(isHash), "Unexpected Arbitrum proof length or node.");
  let current = keccak256(messageHash);
  for (const sibling of proof) {
    current = keccak256(concatHex((position & 1n) === 0n ? [current, sibling] : [sibling, current]));
    position >>= 1n;
  }
  return current;
}

type Spent = { event: ReturnType<typeof withdrawalEvent>; blockNumber: bigint };
async function inspect(
  input: WithdrawalInput,
  discover = false,
): Promise<WithdrawalReport & { spent?: Spent }> {
  const { chainId, l1, l2, hash, signal } = input;
  active(signal);
  verify(chainId === 42161 || chainId === 421614, "Select Arbitrum One or Arbitrum Sepolia.");
  const network = networks[chainId];
  verify(
    l2.chain?.id === chainId && l1.chain?.id === network.parent && input.proofSubmitter === undefined,
    "The Arbitrum and Ethereum networks do not match.",
  );
  verify(isHash(hash) && hash !== zeroHash, "Enter an Arbitrum withdrawal transaction hash.");
  const receipt = await l2.request({ method: "eth_getTransactionReceipt", params: [hash] });
  active(signal);
  if (receipt === null)
    return {
      status: "pending",
      detail: "No L2 receipt found. Check the hash and network or try again later.",
    };
  verify(
    receipt.transactionHash.toLowerCase() === hash.toLowerCase() &&
      isHash(receipt.blockHash) &&
      receipt.blockHash !== zeroHash &&
      (receipt.to === arbSys ||
        (chainId === 42161 && receipt.to && parseAddress(receipt.to) === arbGateways.l2Router)),
    "Expected an ArbSys or supported Arbitrum gateway router receipt for this hash.",
  );
  if (receipt.status === "0x0")
    return { status: "failed", detail: "The Arbitrum withdrawal reverted. There is no claim." };
  verify(receipt.status === "0x1", "Invalid Arbitrum receipt status.");
  const event = await verifyOrigin(input, receipt);
  const { sender, recipient, amount, messageHash, position, arbBlockNum, ethBlockNum, timestamp } = event;
  const { root, size, blockNumber, confirmedBlock, assertionHash } = await confirmedRoot(input, network);
  const evidence = [
    { label: "L1 Outbox", value: network.outbox },
    { label: "L2 message index", value: position.toString() },
    { label: "Confirmed L2 block", value: confirmedBlock.toString() },
    { label: "Send count", value: size.toString() },
    { label: "Send root", value: root },
    { label: "L1 assertion", value: assertionHash },
    { label: "L1 snapshot", value: blockNumber.toString() },
  ];
  const token = event.token;
  if (token) {
    await verifyTokenExit(input, blockNumber, event);
    evidence.push(
      { label: "L1 token", value: token.pair.l1 },
      { label: "L2 token", value: token.pair.l2 },
      { label: "L2 gateway", value: event.caller },
      { label: "L1 gateway", value: event.destination },
      { label: "Gateway exit number", value: token.exitNum.toString() },
    );
  }
  const summary = {
    sender,
    recipient,
    amount,
    symbol: token?.pair.l1Symbol ?? "ETH",
    decimals: token?.pair.decimals ?? 18,
    messageHash,
    evidence,
  };
  const included = position < size;
  const blockConfirmed = arbBlockNum <= confirmedBlock;
  verify(included === blockConfirmed, "Inconsistent confirmed send count.");
  if (!included) {
    return {
      ...summary,
      status: "waiting",
      detail: "The latest confirmed assertion does not include this withdrawal yet.",
    };
  }

  const [send, reportedRoot, proof] = await l2.readContract({
    address: nodeInterface,
    abi: nodeAbi,
    functionName: "constructOutboxProof",
    args: [size, position],
  });
  active(signal);
  verify(
    send === messageHash && reportedRoot === root && proofRoot(messageHash, position, size, proof) === root,
    "The withdrawal proof does not match the confirmed Outbox root.",
  );
  evidence.push({ label: "Verified proof nodes", value: proof.length.toString() });
  const spent = await l1.readContract({
    address: network.outbox,
    abi: outboxAbi,
    functionName: "isSpent",
    args: [position],
    blockNumber,
  });
  active(signal);
  verify(typeof spent === "boolean", "Unexpected Outbox status.");
  if (spent)
    return {
      ...summary,
      status: "claimed",
      detail: "The L1 Outbox already marked this message as spent.",
      ...(discover ? { spent: { event, blockNumber } } : {}),
    };
  const data = encodeFunctionData({
    abi: outboxAbi,
    functionName: "executeTransaction",
    args: [
      proof,
      position,
      event.caller,
      event.destination,
      arbBlockNum,
      ethBlockNum,
      timestamp,
      event.callvalue,
      event.data,
    ],
  });
  return {
    ...summary,
    status: "ready-to-claim",
    detail: token
      ? "The Outbox proof and gateway payout match. Exits can be redirected. Refresh the status and simulate before signing."
      : "Proof verified against the L1 Outbox. Recheck the recipient and simulate before signing. The L1 caller pays gas.",
    action: { kind: "claim", tx: { to: network.outbox, value: 0n, data } },
  };
}

export async function trackArbitrum(input: WithdrawalInput): Promise<WithdrawalReport> {
  try {
    return await inspect(input);
  } catch (error) {
    active(input.signal);
    if (error instanceof VerificationError) throw error;
    // Never surface a provider's payloads, URLs or revert messages.
    throw new VerificationError(
      "Unable to verify this Arbitrum withdrawal. Check the L2 hash and both RPCs' support for Nitro headers, assertion logs and Outbox proofs.",
    );
  }
}
type ArbWithdrawalHistory = Pick<
  WithdrawalReport,
  "detail" | "recipient" | "sender" | "amount" | "symbol" | "decimals"
> & {
  status: "pending" | "waiting" | "ready-to-claim" | "failed" | "executed" | "delivered";
  destinationHash?: Hex;
};

function historyClient(chain: Chain, read: Read): PublicClient {
  return createPublicClient({
    chain,
    ccipRead: false,
    cacheTime: 0,
    transport: custom(
      { request: ({ method, params }: { method: string; params?: unknown[] }) => read(method, params) },
      { retryCount: 0 },
    ),
  });
}

const executedEvent = "OutBoxTransactionExecuted(address,address,uint256,uint256)";
const word = (value: bigint) => toHex(value, { size: 32 });

async function verifyExecution(
  read: Read,
  outbox: Address,
  spent: Spent,
  target: Hex | undefined,
  historical: boolean,
): Promise<Pick<ArbWithdrawalHistory, "status" | "detail" | "destinationHash">> {
  const { event, blockNumber: head } = spent;
  const { destination, caller, position, token, sender, recipient, amount } = event;
  const executed = {
    status: "executed" as const,
    detail: "The Outbox marked the message spent. Supply the direct L1 execution hash to check the payment.",
  };
  const found = target
    ? undefined
    : await locateArbEvent({
        read,
        address: outbox,
        first: event.ethBlockNum,
        head,
        position: word(position),
        topics: [toEventSelector(executedEvent), padHex(destination), padHex(caller), zeroHash],
        transitioned: historical
          ? async (block) => {
              const data = encodeFunctionData({ abi: outboxAbi, functionName: "isSpent", args: [position] });
              const result = await read("eth_call", [{ to: outbox, data }, toHex(block)]);
              verify(result === zeroHash || result === word(1n), "Invalid historical Outbox status.");
              return result !== zeroHash;
            }
          : undefined,
      });
  const hash = target ?? found?.hash;
  if (!hash) return executed;
  const claim = await receipt(read, hash);
  verify(
    claim && claim.success && claim.blockNumber >= event.ethBlockNum && claim.blockNumber <= head,
    "Expected a successful Ethereum receipt at the withdrawal snapshot.",
  );
  const log = claim.event(outbox, executedEvent, 3);
  verify(
    log &&
      same(log.topics[1], padHex(destination)) &&
      same(log.topics[2], padHex(caller)) &&
      log.topics[3] === zeroHash &&
      log.data === word(position),
    "The Outbox event does not match the withdrawal.",
  );
  if (found) checkArbLog(found, claim, log);
  if (claim.to !== outbox)
    return {
      ...executed,
      destinationHash: hash,
      detail: "This transaction relayed the Outbox call. Verify the internal payout independently.",
    };

  // An older execution can legitimately use a different proof from today's
  // confirmed assertion. Rebuild its root and check the Outbox registry.
  const tx = await claim.transaction();
  const { args, functionName } = decodeFunctionData({ abi: outboxAbi, data: tx.data });
  verify(functionName === "executeTransaction" && tx.value === 0n, "Expected a direct Outbox execution.");
  const [proof] = args;
  verify(
    proof.length <= 64 &&
      position < 1n << BigInt(proof.length) &&
      same(
        tx.data,
        encodeFunctionData({
          abi: outboxAbi,
          functionName: "executeTransaction",
          args: [
            proof,
            position,
            caller,
            destination,
            event.arbBlockNum,
            event.ethBlockNum,
            event.timestamp,
            event.callvalue,
            event.data,
          ],
        }),
      ),
    "The Outbox transaction does not match this proven message.",
  );
  const root = proofRoot(event.messageHash, position, 1n << BigInt(proof.length), proof);
  const data = encodeFunctionData({ abi: outboxAbi, functionName: "roots", args: [root] });
  const registered = await read("eth_call", [{ to: outbox, data }, toHex(head)]);
  verify(
    typeof registered === "string" && isHash(registered) && registered !== zeroHash,
    "The execution proof has no registered Outbox root.",
  );
  if (token) {
    const transfer = claim.event(token.pair.l1, "Transfer(address,address,uint256)", 2);
    const finalized = claim.event(
      arbGateways.l1,
      "WithdrawalFinalized(address,address,address,uint256,uint256)",
      3,
    );
    if (!transfer && !finalized)
      return {
        ...executed,
        destinationHash: hash,
        detail: "No matching Ethereum token release was recorded.",
      };
    verify(
      transfer &&
        finalized &&
        log.index < transfer.index &&
        transfer.index < finalized.index &&
        same(transfer.topics[1], padHex(arbGateways.l1)) &&
        same(transfer.topics[2], padHex(recipient)) &&
        transfer.data === word(amount) &&
        same(finalized.topics[1], padHex(sender)) &&
        same(finalized.topics[2], padHex(recipient)) &&
        finalized.topics[3] === word(token.exitNum) &&
        same(
          finalized.data,
          encodeAbiParameters(parseAbiParameters("address,uint256"), [token.pair.l1, amount]),
        ),
      "The gateway release and finalization do not match the original withdrawal.",
    );
  }
  return {
    status: "delivered",
    destinationHash: hash,
    detail: token
      ? "The Ethereum gateway released the exact token amount to the original recipient."
      : "The direct Ethereum Outbox call successfully transferred the proven ETH value to the recipient.",
  };
}

/** Read-only history projection. The claim builder is deliberately separate. */
export async function verifyArbWithdrawal(input: ArbRequest): Promise<ArbWithdrawalHistory> {
  const { source, destination } = input;
  verify(
    (source === 42161 || source === 421614) && networks[source].parent === destination,
    "Choose a supported Arbitrum withdrawal route.",
  );
  const { hash, target, signal, src, dst } = await arbReaders(input);
  const l1 = historyClient(chainRegistry[destination], dst.read),
    l2 = historyClient(chainRegistry[source], src.read);
  try {
    const report = await inspect({ chainId: source, hash, l1, l2, signal }, true);
    signal.throwIfAborted();
    const { status, detail, sender, recipient, amount, symbol, decimals, spent } = report;
    const summary = { sender, recipient, amount, symbol, decimals };
    if (!spent) {
      verify(
        status === "pending" || status === "waiting" || status === "ready-to-claim" || status === "failed",
        "Unexpected Arbitrum withdrawal status.",
      );
      verify(!target, "The supplied L1 transaction has no matching spent withdrawal.");
      return { ...summary, status, detail };
    }
    const result = await verifyExecution(
      dst.read,
      networks[source].outbox,
      spent,
      target,
      input.historical !== false,
    );
    signal.throwIfAborted();
    return { ...summary, ...result };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof VerificationError) throw error;
    throw new VerificationError(
      "Could not verify Arbitrum execution. Check both RPCs, archive support and the L1 execution hash.",
    );
  }
}
