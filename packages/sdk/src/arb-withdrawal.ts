import { buildBridgeWithdrawal, parseAddress, type DraftChainId } from "@txcanvas/core";
import {
  concatHex,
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
  zeroHash,
  type Address,
  type Hex,
  type RpcTransactionReceipt,
} from "viem";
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

function withdrawalEvent(receipt: RpcTransactionReceipt) {
  const events = receipt.logs.filter(
    (log) => log.address.toLowerCase() === arbSys && log.topics[0]?.toLowerCase() === toEventSelector(sent),
  );
  verify(events.length === 1, "Expected one native ETH withdrawal emitted by ArbSys.");
  const log = events[0];
  verify(
    log.removed === false &&
      log.blockHash === receipt.blockHash &&
      log.blockNumber === receipt.blockNumber &&
      log.transactionHash === receipt.transactionHash &&
      log.transactionIndex === receipt.transactionIndex &&
      log.topics.length === 4 &&
      log.topics.every(isHash) &&
      log.data.length === 2 + 224 * 2,
    "Unexpected ArbSys event or receipt metadata.",
  );
  const { args } = decodeEventLog({ abi: [sent], topics: log.topics, data: log.data, strict: true });
  const { caller, destination, arbBlockNum, ethBlockNum, timestamp, callvalue, position } = args;
  const sender = parseAddress(receipt.from);
  const recipient = parseAddress(destination);
  const eventData = encodeAbiParameters(
    parseAbiParameters("address, uint256, uint256, uint256, uint256, bytes"),
    [sender, arbBlockNum, ethBlockNum, timestamp, callvalue, "0x"],
  );
  verify(
    sender === caller &&
      log.topics[1]?.toLowerCase() === "0x" + recipient.slice(2).toLowerCase().padStart(64, "0") &&
      args.data === "0x" &&
      log.data.toLowerCase() === eventData.toLowerCase() &&
      callvalue > 0n &&
      position < uint64Limit &&
      arbBlockNum === rpcQuantity(receipt.blockNumber) &&
      ethBlockNum > 0n &&
      timestamp > 0n,
    "Only a direct ETH withdrawal with matching sender, recipient and empty message is supported.",
  );
  const messageHash = keccak256(
    encodePacked(
      ["address", "address", "uint256", "uint256", "uint256", "uint256", "bytes"],
      [sender, recipient, arbBlockNum, ethBlockNum, timestamp, callvalue, "0x"],
    ),
  );
  verify(BigInt(messageHash) === args.hash, "The withdrawal message hash does not match the event.");
  return { sender, recipient, amount: callvalue, position, arbBlockNum, ethBlockNum, timestamp, messageHash };
}

async function verifyOrigin(input: WithdrawalInput, receipt: RpcTransactionReceipt) {
  const { chainId, l2, signal, hash } = input;
  const event = withdrawalEvent(receipt);
  const { amount, recipient, sender, timestamp, ethBlockNum } = event;
  // Reuse Bridge's destination exclusions and canonical withdrawEth(address) encoding.
  const { tx } = buildBridgeWithdrawal({ chainId, amount: formatEther(amount), recipient, minGasLimit: "" });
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
      source.to === tx.to &&
      parseAddress(source.from) === sender &&
      rpcQuantity(source.value) === amount &&
      source.input.toLowerCase() === tx.data.toLowerCase(),
    "The source transaction does not match a direct ArbSys.withdrawEth call.",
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

async function inspect(input: WithdrawalInput): Promise<WithdrawalReport> {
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
      receipt.to === arbSys,
    "Expected a direct ArbSys withdrawal receipt for this hash.",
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
  const summary = { sender, recipient, amount, symbol: "ETH", decimals: 18, messageHash, evidence };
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
    return { ...summary, status: "claimed", detail: "The L1 Outbox already marked this message as spent." };
  const data = encodeFunctionData({
    abi: outboxAbi,
    functionName: "executeTransaction",
    args: [proof, position, sender, recipient, arbBlockNum, ethBlockNum, timestamp, amount, "0x"],
  });
  return {
    ...summary,
    status: "ready-to-claim",
    detail:
      "Proof verified against the L1 Outbox. Recheck the recipient and simulate before signing. The L1 caller pays gas.",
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
      "Unable to verify this ETH withdrawal. Check the L2 hash and both RPCs' support for Nitro headers, assertion logs and Outbox proofs.",
    );
  }
}
