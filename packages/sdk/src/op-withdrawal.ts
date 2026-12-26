import {
  BaseError,
  ContractFunctionRevertedError,
  TransactionReceiptNotFoundError,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  fromRlp,
  isHex,
  keccak256,
  padHex,
  parseAbi,
  parseAbiParameters,
  toEventSelector,
  toHex,
  toRlp,
  zeroAddress,
  zeroHash,
  type Address,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { getWithdrawalHashStorageSlot, getWithdrawals, isSuperGameType } from "viem/op-stack";
import { bridgeTokenPairs, isProductionChain, opDeployments, parseAddress } from "@txcanvas/core";
import type { WithdrawalInput, WithdrawalReport } from "./withdrawal-shared";

const passer = "0x4200000000000000000000000000000000000016";
const messenger = "0x4200000000000000000000000000000000000007";
const bridge = "0x4200000000000000000000000000000000000010";
type Deployment = { portal: Address; messenger: Address; bridge: Address };

const relayAbi = parseAbi(["function relayMessage(uint256,address,address,uint256,uint256,bytes) payable"]);
const bridgeAbi = parseAbi([
  "function finalizeBridgeETH(address,address,uint256,bytes) payable",
  "function finalizeBridgeERC20(address,address,address,address,uint256,bytes)",
]);
const portalAbi = parseAbi([
  "function finalizedWithdrawals(bytes32) view returns (bool)",
  "function paused() view returns (bool)",
  "function numProofSubmitters(bytes32) view returns (uint256)",
  "function proofSubmitters(bytes32,uint256) view returns (address)",
  "function provenWithdrawals(bytes32,address) view returns (address,uint64)",
  "function checkWithdrawal(bytes32,address) view",
  "function disputeGameFactory() view returns (address)",
  "function respectedGameType() view returns (uint32)",
  "function anchorStateRegistry() view returns (address)",
  "function proveWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes),uint256,(bytes32,bytes32,bytes32,bytes32),bytes[])",
  "function finalizeWithdrawalTransactionExternalProof((uint256,address,address,uint256,uint256,bytes),address)",
]);
const factoryAbi = parseAbi([
  "function gameCount() view returns (uint256)",
  "function gameAtIndex(uint256) view returns (uint32,uint64,address)",
  "function findLatestGames(uint32,uint256,uint256) view returns ((uint256 index,bytes32 metadata,uint64 timestamp,bytes32 rootClaim,bytes extraData)[])",
]);
const registryAbi = parseAbi([
  "function isGameProper(address) view returns (bool)",
  "function isGameRespected(address) view returns (bool)",
]);
const gameAbi = parseAbi([
  "function l2SequenceNumber() view returns (uint256)",
  "function status() view returns (uint8)",
  "function rootClaimByChainId(uint256) view returns (bytes32)",
]);
const messengerAbi = parseAbi(["function successfulMessages(bytes32) view returns (bool)"]);

class ReviewError extends Error {}
function requireCheck(ok: unknown, message: string): asserts ok {
  if (!ok) throw new ReviewError(message);
}
function active(input: WithdrawalInput) {
  requireCheck(!input.signal.aborted, "Withdrawal review cancelled.");
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const hash = (hex: string): hex is Hex => /^0x[0-9a-fA-F]{64}$/.test(hex);

// Validate both directions of the encoding. A selector match alone does not bind a log
// to the selected messenger, token pair, amount, recipient or transaction.
function reviewMessage(input: WithdrawalInput, receipt: TransactionReceipt, l1: Deployment) {
  const malformed = "Expected one consistent Standard Bridge withdrawal in this receipt.";
  const matchingLog = (contract: Address, event: string) => {
    const selector = toEventSelector(event);
    const matches = receipt.logs.filter(
      (log) => same(log.address, contract) && same(log.topics[0] ?? "", selector),
    );
    const log = matches[0];
    requireCheck(
      matches.length === 1 &&
        !log.removed &&
        same(log.transactionHash, input.hash) &&
        same(log.blockHash, receipt.blockHash) &&
        log.blockNumber === receipt.blockNumber &&
        Number.isSafeInteger(log.logIndex) &&
        log.logIndex >= 0 &&
        log.data.length <= 8194,
      malformed,
    );
    return log;
  };
  const checkLog = (contract: Address, event: string, indexed: readonly Address[], data: Hex) => {
    const log = matchingLog(contract, event);
    requireCheck(
      log.topics.length === 1 + indexed.length &&
        indexed.every((addr, i) => same(log.topics[i + 1] ?? "", padHex(addr, { size: 32 }))) &&
        same(log.data, data),
      malformed,
    );
    return log.logIndex;
  };
  const passed = matchingLog(passer, "MessagePassed(uint256,address,address,uint256,uint256,bytes,bytes32)");
  const [message] = getWithdrawals({ logs: [passed] });
  requireCheck(message && same(message.sender, messenger) && same(message.target, l1.messenger), malformed);
  const { nonce, sender, target, value, gasLimit, data, withdrawalHash } = message;
  const withdrawal = [nonce, sender, target, value, gasLimit, data] as const;
  requireCheck(
    nonce >> 240n === 1n &&
      gasLimit > 0n &&
      passed.topics.length === 4 &&
      same(passed.topics[1] ?? "", toHex(nonce, { size: 32 })) &&
      same(passed.topics[2] ?? "", padHex(sender, { size: 32 })) &&
      same(passed.topics[3] ?? "", padHex(target, { size: 32 })) &&
      same(
        passed.data,
        encodeAbiParameters(parseAbiParameters("uint256,uint256,bytes,bytes32"), [
          value,
          gasLimit,
          data,
          withdrawalHash,
        ]),
      ) &&
      same(
        withdrawalHash,
        keccak256(
          encodeAbiParameters(
            parseAbiParameters("uint256,address,address,uint256,uint256,bytes"),
            withdrawal,
          ),
        ),
      ),
    malformed,
  );

  const relay = decodeFunctionData({ abi: relayAbi, data });
  const [messageNonce, origin, destination, relayedValue, minGas, payload] = relay.args;
  requireCheck(
    messageNonce >> 240n === 1n &&
      same(origin, bridge) &&
      same(destination, l1.bridge) &&
      relayedValue === value &&
      minGas < gasLimit &&
      same(encodeFunctionData({ abi: relayAbi, functionName: "relayMessage", args: relay.args }), data),
    malformed,
  );
  const sent = checkLog(
    messenger,
    "SentMessage(address,address,bytes,uint256,uint256)",
    [destination],
    encodeAbiParameters(parseAbiParameters("address,bytes,uint256,uint256"), [
      origin,
      payload,
      messageNonce,
      minGas,
    ]),
  );
  const extension = checkLog(
    messenger,
    "SentMessageExtension1(address,uint256)",
    [origin],
    toHex(value, { size: 32 }),
  );
  requireCheck(passed.logIndex < sent && sent < extension, malformed);

  const call = decodeFunctionData({ abi: bridgeAbi, data: payload });
  const transfer = (() => {
    if (call.functionName === "finalizeBridgeETH") {
      const [from, to, amount, extra] = call.args;
      requireCheck(
        amount === value &&
          extra === "0x" &&
          same(
            payload,
            encodeFunctionData({
              abi: bridgeAbi,
              functionName: call.functionName,
              args: call.args,
            }),
          ),
        malformed,
      );
      const index = checkLog(
        bridge,
        "ETHBridgeInitiated(address,address,uint256,bytes)",
        [from, to],
        encodeAbiParameters(parseAbiParameters("uint256,bytes"), [amount, extra]),
      );
      return { from, to, amount, index, symbol: "ETH", decimals: 18 };
    }
    const [l1Token, l2Token, from, to, amount, extra] = call.args;
    const pair = bridgeTokenPairs(input.chainId).find(
      (item) => same(item.l1, l1Token) && same(item.l2, l2Token),
    );
    requireCheck(
      pair &&
        value === 0n &&
        extra === "0x" &&
        same(
          payload,
          encodeFunctionData({
            abi: bridgeAbi,
            functionName: call.functionName,
            args: call.args,
          }),
        ),
      "Unrecognized Standard Bridge token pair or withdrawal payload.",
    );
    const index = checkLog(
      bridge,
      "ERC20BridgeInitiated(address,address,address,address,uint256,bytes)",
      [l2Token, l1Token, from],
      encodeAbiParameters(parseAbiParameters("address,uint256,bytes"), [to, amount, extra]),
    );
    return {
      from,
      to,
      amount,
      index,
      symbol: pair.l1Symbol,
      sourceSymbol: pair.symbol,
      decimals: pair.decimals,
      l1Token,
      l2Token,
    };
  })();
  requireCheck(
    transfer.index < passed.logIndex &&
      transfer.amount > 0n &&
      !bridgeTokenPairs(input.chainId).some(
        (pair) => same(pair.l1, transfer.to) || same(pair.l2, transfer.to),
      ) &&
      ![l1.portal, l1.bridge, l1.messenger, bridge, messenger, passer].some((addr) =>
        same(addr, transfer.to),
      ),
    malformed,
  );
  const details = {
    sender: parseAddress(transfer.from),
    recipient: parseAddress(transfer.to),
    amount: transfer.amount,
    symbol: transfer.symbol,
    decimals: transfer.decimals,
    messageHash: withdrawalHash,
  };
  const relayHash = keccak256(data);
  const evidence = [
    { label: "L2 block", value: String(receipt.blockNumber) },
    { label: "L1 portal", value: l1.portal },
    { label: "L1 bridge", value: l1.bridge },
    { label: "Relay hash", value: relayHash },
  ];
  if (transfer.l1Token && transfer.l2Token)
    evidence.push(
      { label: "L2 token", value: transfer.sourceSymbol + " · " + transfer.l2Token },
      { label: "L1 token", value: transfer.l1Token },
    );
  return { details, withdrawal, relayHash, evidence };
}

// Verify the single sentMessages[withdrawalHash] == 1 storage path. The portal
// requires inline children as separate proof entries when they occur.
function storageNodes(root: Hex, slot: Hex, nodes: readonly Hex[]) {
  const invalid = "The message passer proof does not match the requested withdrawal.";
  requireCheck(nodes.length > 0 && nodes.length <= 65 && hash(root), invalid);
  const key = keccak256(slot).slice(2);
  const proof: Hex[] = [];
  let pointer = root;
  let offset = 0;
  let next = 0;
  while (proof.length <= 64) {
    const inline = pointer.length < 66;
    const raw = inline ? pointer : nodes[next++];
    requireCheck(
      raw &&
        raw.length <= 2050 &&
        isHex(raw, { strict: true, even: true }) &&
        (inline || same(keccak256(raw), pointer)),
      invalid,
    );
    if (inline && next < nodes.length && same(nodes[next], raw)) next++;
    const node = fromRlp(raw);
    requireCheck(Array.isArray(node), invalid);
    proof.push(raw);
    let child;
    if (node.length === 17) {
      requireCheck(offset < key.length, invalid);
      child = node[parseInt(key[offset++], 16)];
    } else {
      requireCheck(node.length === 2 && typeof node[0] === "string", invalid);
      const path = node[0].slice(2);
      requireCheck(/^(?:[02]0|[13])/.test(path), invalid);
      const suffix = path.slice(path[0] === "1" || path[0] === "3" ? 1 : 2);
      requireCheck(key.startsWith(suffix, offset), invalid);
      offset += suffix.length;
      if (path[0] === "2" || path[0] === "3") {
        requireCheck(offset === key.length && node[1] === "0x01" && next === nodes.length, invalid);
        return proof;
      }
      requireCheck(suffix.length > 0, invalid);
      child = node[1];
    }
    if (Array.isArray(child)) {
      pointer = toRlp(child);
      requireCheck(pointer.length < 66, invalid);
    } else {
      requireCheck(typeof child === "string" && hash(child), invalid);
      pointer = child;
    }
  }
  throw new ReviewError(invalid);
}

type Snapshot = {
  input: WithdrawalInput;
  portal: Address;
  registry: Address;
  blockNumber: bigint;
  timestamp: bigint;
};

async function validGame(snapshot: Snapshot, address: Address) {
  const { input, registry, blockNumber } = snapshot;
  const config = { address: registry, abi: registryAbi, args: [address] as const, blockNumber };
  const [proper, respected, status] = await Promise.all([
    input.l1.readContract({ ...config, functionName: "isGameProper" }),
    input.l1.readContract({ ...config, functionName: "isGameRespected" }),
    input.l1.readContract({ address, abi: gameAbi, blockNumber, functionName: "status" }),
  ]);
  active(input);
  return proper && respected && (status === 0 || status === 2);
}

async function existingProof(snapshot: Snapshot, withdrawalHash: Hex) {
  const { input, blockNumber, portal } = snapshot;
  const config = { address: portal, abi: portalAbi, blockNumber };
  const { l1 } = input;
  const help = "Enter the proof submitter from the L1 WithdrawalProvenExtension1 event and try again.";
  let count = 0n;
  const candidates = new Set<Address>();
  if (input.proofSubmitter) {
    candidates.add(parseAddress(input.proofSubmitter));
  } else {
    try {
      count = await l1.readContract({
        ...config,
        functionName: "numProofSubmitters",
        args: [withdrawalHash],
      });
      active(input);
      // A later submission can coexist with a mature proof by an earlier submitter.
      const length = count > 4n ? 4 : Number(count);
      const addresses = await Promise.all(
        Array.from({ length }, (_, i) =>
          l1.readContract({
            ...config,
            functionName: "proofSubmitters",
            args: [withdrawalHash, count - 1n - BigInt(i)],
          }),
        ),
      );
      for (const address of addresses) candidates.add(parseAddress(address));
    } catch {
      active(input);
      throw new ReviewError("Automatic proof lookup failed. " + help);
    }
  }
  let waiting: Address | undefined;
  for (const address of candidates) {
    active(input);
    const args = [withdrawalHash, address] as const;
    const [game, time] = await l1.readContract({ ...config, functionName: "provenWithdrawals", args });
    if (!time || game === zeroAddress) {
      requireCheck(
        !input.proofSubmitter,
        "No proof from this address. Clear the field to search automatically.",
      );
      continue;
    }
    active(input);
    try {
      // The portal itself decides whether both game finality and proof age are sufficient.
      await l1.readContract({ ...config, functionName: "checkWithdrawal", args });
      active(input);
      return { ready: true, address };
    } catch (error) {
      active(input);
      const revert =
        error instanceof BaseError && error.walk((cause) => cause instanceof ContractFunctionRevertedError);
      if (!(revert instanceof ContractFunctionRevertedError)) throw error;
      if (!waiting && (await validGame(snapshot, game))) waiting = address;
    }
  }
  if (waiting) return { ready: false, address: waiting };
  requireCheck(count <= 4n, "No valid proof among the four most recent submissions. " + help);
  return undefined;
}

async function gameForReceipt(snapshot: Snapshot, origin: { number: bigint; timestamp: bigint }) {
  const { input, portal, blockNumber } = snapshot;
  const { l1, l2 } = input;
  const config = { address: portal, abi: portalAbi, blockNumber };
  const [factory, gameType] = await Promise.all([
    l1.readContract({ ...config, functionName: "disputeGameFactory" }),
    l1.readContract({ ...config, functionName: "respectedGameType" }),
  ]);
  active(input);
  const games = { address: parseAddress(factory), abi: factoryAbi, blockNumber };
  const count = await l1.readContract({ ...games, functionName: "gameCount" });
  if (!count) return;
  active(input);
  const limit = count > 5n ? 5n : count;
  const recent = await l1.readContract({
    ...games,
    functionName: "findLatestGames",
    args: [gameType, count - 1n, limit],
  });
  const invalid = "Could not verify the dispute game against the portal factory.";
  requireCheck(recent.length <= Number(limit), invalid);
  const superRoot = isSuperGameType(gameType);
  for (const game of recent) {
    active(input);
    if (game.timestamp >= snapshot.timestamp) continue;
    requireCheck(game.index < count, invalid);
    const [type, timestamp, address] = await l1.readContract({
      ...games,
      functionName: "gameAtIndex",
      args: [game.index],
    });
    requireCheck(
      type === gameType &&
        timestamp === game.timestamp &&
        same(game.metadata, encodePacked(["uint32", "uint64", "address"], [type, timestamp, address])),
      invalid,
    );
    active(input);
    const sequence = await l1.readContract({
      address,
      abi: gameAbi,
      functionName: "l2SequenceNumber",
      blockNumber,
    });
    if (sequence < (superRoot ? origin.timestamp : origin.number)) continue;
    if (!(await validGame(snapshot, address))) continue;
    let number = sequence;
    let root = game.rootClaim;
    if (superRoot) {
      // Super-game sequence numbers are timestamps. Derive the block as viem does,
      // then verify the exact timestamp and use the chain-specific output root.
      const latest = await l2.getBlock({ blockTag: "latest" });
      if (!latest.number || sequence > latest.timestamp) continue;
      const parent = await l2.getBlock({ blockNumber: latest.number - 1n });
      const step = latest.timestamp - parent.timestamp;
      if (step <= 0n || (latest.timestamp - sequence) % step !== 0n) continue;
      number = latest.number - (latest.timestamp - sequence) / step;
      if (number < origin.number) continue;
      root = await l1.readContract({
        address,
        abi: gameAbi,
        blockNumber,
        functionName: "rootClaimByChainId",
        args: [BigInt(input.chainId)],
      });
    }
    active(input);
    return { index: game.index, number, root, gameType, timestamp: superRoot ? sequence : undefined };
  }
}

type Proposal = { index: bigint; number: bigint; root: Hex; timestamp?: bigint; gameType?: number };
async function prove(
  snapshot: Omit<Snapshot, "registry">,
  proposal: Proposal,
  message: ReturnType<typeof reviewMessage>,
) {
  const { input, portal, blockNumber } = snapshot;
  const slot = getWithdrawalHashStorageSlot({ withdrawalHash: message.details.messageHash });
  const [block, proof] = await Promise.all([
    input.l2.getBlock({ blockNumber: proposal.number }),
    input.l2.getProof({ address: passer, storageKeys: [slot], blockNumber: proposal.number }),
  ]);
  active(input);
  const entry = proof.storageProof[0];
  requireCheck(
    block.number === proposal.number &&
      hash(block.hash) &&
      hash(block.stateRoot) &&
      (proposal.timestamp === undefined || proposal.timestamp === block.timestamp) &&
      same(proof.address, passer) &&
      proof.storageProof.length === 1 &&
      entry.value === 1n &&
      /^0x[0-9a-f]{1,64}$/i.test(entry.key) &&
      BigInt(entry.key) === BigInt(slot),
    "The L2 RPC did not prove this withdrawal at the selected block.",
  );
  const output = [zeroHash, block.stateRoot, proof.storageHash, block.hash] as const;
  const root = keccak256(encodeAbiParameters(parseAbiParameters("bytes32,bytes32,bytes32,bytes32"), output));
  requireCheck(
    same(root, proposal.root),
    "The L2 output root does not match the L1 proposal. Check both RPCs.",
  );
  const nodes = storageNodes(proof.storageHash, slot, entry.proof);
  const data = encodeFunctionData({
    abi: portalAbi,
    functionName: "proveWithdrawalTransaction",
    args: [message.withdrawal, proposal.index, output, nodes],
  });
  // Read-only preflight against the exact portal, proposal and L1 snapshot. Never send or sign.
  const check = await input.l1.call({ to: portal, data, blockNumber });
  active(input);
  requireCheck(!check.data || check.data === "0x", "The portal returned an unexpected proof response.");
  if (proposal.gameType !== undefined)
    message.evidence.push({ label: "Game type", value: String(proposal.gameType) });
  message.evidence.push(
    { label: proposal.gameType === undefined ? "Output index" : "Game index", value: String(proposal.index) },
    { label: "Output block", value: String(proposal.number) },
    { label: "Output root", value: root },
  );
  return { to: portal, data, value: 0n };
}

// Hemi pins an L2OutputOracle. Never infer the portal version from a failed game lookup.
const oraclePortalAbi = parseAbi([
  "function l2Oracle() view returns (address)",
  "function provenWithdrawals(bytes32) view returns (bytes32,uint128,uint128)",
  "function finalizeWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes))",
]);
const oracleAbi = parseAbi([
  "function nextOutputIndex() view returns (uint256)",
  "function getL2Output(uint256) view returns ((bytes32,uint128,uint128))",
  "function FINALIZATION_PERIOD_SECONDS() view returns (uint256)",
]);

async function inspectOracle(
  snapshot: Omit<Snapshot, "registry">,
  oracle: Address,
  origin: bigint,
  message: ReturnType<typeof reviewMessage>,
): Promise<WithdrawalReport> {
  const { input, portal, blockNumber, timestamp } = snapshot;
  const { l1 } = input;
  const config = { address: portal, abi: oraclePortalAbi, blockNumber };
  const outputs = { address: oracle, abi: oracleAbi, blockNumber };
  const { details, evidence } = message;
  const report = { ...details, evidence };
  requireCheck(!input.proofSubmitter, "This portal records a single proof per withdrawal.");
  const configured = await l1.readContract({ ...config, functionName: "l2Oracle" });
  active(input);
  requireCheck(same(configured, oracle), "The portal output oracle has changed. Verify the deployment.");
  evidence.push({ label: "L2 output oracle", value: oracle });
  const [count, [provenRoot, provenAt, index]] = await Promise.all([
    l1.readContract({ ...outputs, functionName: "nextOutputIndex" }),
    l1.readContract({ ...config, functionName: "provenWithdrawals", args: [details.messageHash] }),
  ]);
  active(input);
  const waiting = {
    ...report,
    status: "waiting",
    detail: "Waiting for a covering L2 output proposal.",
  } as const;
  if (count === 0n || (provenAt && index >= count)) return waiting;
  const output = async (id: bigint) => {
    const [root, proposedAt, number] = await l1.readContract({
      ...outputs,
      functionName: "getL2Output",
      args: [id],
    });
    active(input);
    requireCheck(
      hash(root) && root !== zeroHash && proposedAt > 0n && proposedAt <= timestamp,
      "Invalid L2 output proposal.",
    );
    return { index: id, root, proposedAt, number };
  };
  if (provenAt) {
    const proposal = await output(index);
    // Re-prove only if the current root replaced the root accepted by the portal.
    if (same(provenRoot, proposal.root)) {
      requireCheck(
        provenAt <= timestamp && proposal.number >= origin,
        "The recorded proof does not cover this withdrawal.",
      );
      const delay = await l1.readContract({ ...outputs, functionName: "FINALIZATION_PERIOD_SECONDS" });
      active(input);
      const after = (provenAt > proposal.proposedAt ? provenAt : proposal.proposedAt) + delay;
      evidence.push(
        { label: "Output index", value: String(index) },
        { label: "Output root", value: provenRoot },
        { label: "Finalize after (Unix seconds)", value: String(after) },
      );
      if (timestamp <= after)
        return {
          ...report,
          status: "proven",
          detail: "Wait for both the output and the withdrawal proof to mature.",
        };
      const data = encodeFunctionData({
        abi: oraclePortalAbi,
        functionName: "finalizeWithdrawalTransaction",
        args: [message.withdrawal],
      });
      const check = await l1.call({ to: portal, data, blockNumber });
      active(input);
      requireCheck(!check.data || check.data === "0x", "The portal returned an unexpected claim response.");
      return {
        ...report,
        status: "ready-to-claim",
        detail:
          "The proof and output are mature. The portal call simulated successfully. Check the recipient after finalizing.",
        action: { kind: "claim", tx: { to: portal, value: 0n, data } },
      };
    }
  }
  const latest = await output(count - 1n);
  if (latest.number < origin) return waiting;
  const tx = await prove(snapshot, latest, message);
  return {
    ...report,
    status: "ready-to-prove",
    detail:
      "The L2 storage proof matches the oracle output and passed the portal check. Claim separately after the proof matures.",
    action: { kind: "prove", tx },
  };
}

async function inspect(input: WithdrawalInput): Promise<WithdrawalReport> {
  const { chainId, l1, l2 } = input;
  const deployment = opDeployments[chainId];
  requireCheck(
    deployment &&
      hash(input.hash) &&
      l2.chain?.id === chainId &&
      l1.chain?.id === (isProductionChain(chainId) ? 1 : 11155111),
    "Check the L2 transaction hash and the selected network pair.",
  );
  const receipt = await l2.getTransactionReceipt({ hash: input.hash }).catch((error: unknown) => {
    if (error instanceof TransactionReceiptNotFoundError) return;
    throw error;
  });
  active(input);
  if (!receipt)
    return {
      status: "pending",
      detail: "No L2 receipt yet. Check the source network and transaction hash.",
    };
  requireCheck(
    same(receipt.transactionHash, input.hash) && hash(receipt.blockHash) && receipt.blockNumber >= 0n,
    "The L2 receipt does not match this transaction.",
  );
  if (receipt.status === "reverted")
    return { status: "failed", detail: "The L2 withdrawal transaction reverted." };
  requireCheck(
    receipt.status === "success" && receipt.logs.length <= 1024,
    "Invalid or oversized L2 receipt.",
  );
  const message = reviewMessage(input, receipt, deployment);
  const [origin, head] = await Promise.all([
    l2.getBlock({ blockNumber: receipt.blockNumber }),
    l1.getBlock({ blockTag: "latest" }),
  ]);
  active(input);
  requireCheck(
    origin.number === receipt.blockNumber &&
      same(origin.hash, receipt.blockHash) &&
      origin.transactions.some((tx) => same(tx, input.hash)),
    "The withdrawal is absent from the canonical L2 block.",
  );
  const config = { address: deployment.portal, abi: portalAbi, blockNumber: head.number };
  const { details, evidence } = message;
  const args = [details.messageHash] as const;
  const result = { ...details, evidence };
  evidence.push({ label: "L1 block", value: String(head.number) });
  const finalized = await l1.readContract({ ...config, functionName: "finalizedWithdrawals", args });
  active(input);
  if (finalized) {
    const relayed = await l1.readContract({
      address: deployment.messenger,
      abi: messengerAbi,
      functionName: "successfulMessages",
      args: [message.relayHash],
      blockNumber: head.number,
    });
    return relayed
      ? {
          ...result,
          status: "claimed",
          detail:
            "The L1 portal finalized the withdrawal and the messenger recorded success. Verify the recipient balance.",
        }
      : {
          ...result,
          status: "failed",
          detail:
            "The portal finalized this withdrawal without a successful relay. Check the L1 messenger before taking further action.",
        };
  }

  if (await l1.readContract({ ...config, functionName: "paused" })) {
    return {
      ...result,
      status: "waiting",
      detail: "The L1 portal is paused. Check again after it reopens.",
    };
  }
  active(input);
  if (deployment.outputOracle)
    return inspectOracle(
      { input, portal: deployment.portal, blockNumber: head.number, timestamp: head.timestamp },
      deployment.outputOracle,
      origin.number,
      message,
    );
  const registry = await l1.readContract({ ...config, functionName: "anchorStateRegistry" });
  const snapshot = {
    input,
    portal: deployment.portal,
    blockNumber: head.number,
    timestamp: head.timestamp,
    registry: parseAddress(registry),
  };
  active(input);
  const submitter = await existingProof(snapshot, details.messageHash);
  if (submitter) {
    evidence.push({ label: "Proof submitter", value: submitter.address });
    if (!submitter.ready)
      return {
        ...result,
        status: "proven",
        detail:
          "A proof is recorded. The portal has not cleared it for finalization. Check proof maturity and game resolution, or enter a different proof submitter.",
      };
    const data = encodeFunctionData({
      abi: portalAbi,
      functionName: "finalizeWithdrawalTransactionExternalProof",
      args: [message.withdrawal, submitter.address],
    });
    return {
      ...result,
      status: "ready-to-claim",
      detail:
        "The portal accepted this proof submitter in a read-only check. Review the L1 finalization call and fees.",
      action: { kind: "claim", tx: { to: deployment.portal, value: 0n, data } },
    };
  }
  active(input);
  const game = await gameForReceipt(snapshot, origin);
  const tx = game && (await prove(snapshot, game, message));
  return tx
    ? {
        ...result,
        status: "ready-to-prove",
        detail:
          "A matching L2 storage proof passed the L1 portal check. Proving and claiming require separate L1 transactions.",
        action: { kind: "prove", tx },
      }
    : {
        ...result,
        status: "waiting",
        detail: "No eligible recent proposal covers this withdrawal yet. Check again later.",
      };
}

export async function trackOptimism(input: WithdrawalInput): Promise<WithdrawalReport> {
  active(input);
  try {
    const report = await inspect(input);
    active(input);
    return report;
  } catch (error) {
    active(input);
    if (error instanceof ReviewError) throw error;
    throw new Error(
      "Could not verify this Standard Bridge withdrawal. Check the receipt and RPC support for historical blocks, portal calls and eth_getProof.",
    );
  }
}
