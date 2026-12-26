import { describe, expect, it, vi } from "vitest";
import {
  ContractFunctionRevertedError,
  TransactionReceiptNotFoundError,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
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
} from "viem";
import {
  bridgeTokenPairs,
  decodeCall,
  isProductionChain,
  opDeployments,
  type DraftChainId,
} from "@txcanvas/core";
import { trackOptimism } from "./op-withdrawal";
import type { WithdrawalInput } from "./withdrawal-shared";

const txHash = toHex(1n, { size: 32 });
const blockHash = toHex(2n, { size: 32 });
const stateRoot = toHex(3n, { size: 32 });
const sender = "0x1111111111111111111111111111111111111111";
const recipient = "0x2222222222222222222222222222222222222222";
const prover = "0x3333333333333333333333333333333333333333";
const game = "0x4444444444444444444444444444444444444444";
const passer = "0x4200000000000000000000000000000000000016";
const messenger = "0x4200000000000000000000000000000000000007";
const bridge = "0x4200000000000000000000000000000000000010";
const padded = (address: Address) => padHex(address, { size: 32 });
const l1Abi = parseAbi([
  "function finalizeWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes))",
  "function proveWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes),uint256,(bytes32,bytes32,bytes32,bytes32),bytes[])",
  "function finalizeWithdrawalTransactionExternalProof((uint256,address,address,uint256,uint256,bytes),address)",
]);

function fixture(
  chainId: DraftChainId = 10,
  opts: {
    token?: string;
    invalidToken?: boolean;
    target?: Address;
    l1Bridge?: Address;
    amountMismatch?: boolean;
    gameType?: number;
    badLeaf?: boolean;
  } = {},
) {
  const deployment = opDeployments[chainId]!;
  const target = opts.target ?? deployment.messenger;
  const l1Bridge = opts.l1Bridge ?? deployment.bridge;
  const pair = opts.token ? bridgeTokenPairs(chainId).find((p) => p.symbol === opts.token)! : undefined;
  const amount = 1234567890123456789n;
  const value = pair ? 0n : amount;
  const nonce = (1n << 240n) + 14n;
  const gas = 500000n;
  const payload = pair
    ? encodeFunctionData({
        abi: parseAbi(["function finalizeBridgeERC20(address,address,address,address,uint256,bytes)"]),
        args: [pair.l1, opts.invalidToken ? sender : pair.l2, sender, recipient, amount, "0x"],
      })
    : encodeFunctionData({
        abi: parseAbi(["function finalizeBridgeETH(address,address,uint256,bytes)"]),
        args: [sender, recipient, opts.amountMismatch ? 7n : amount, "0x"],
      });
  const data = encodeFunctionData({
    abi: parseAbi(["function relayMessage(uint256,address,address,uint256,uint256,bytes)"]),
    args: [nonce + 1n, bridge, l1Bridge, value, 200000n, payload],
  });
  const withdrawal = [nonce, messenger, target, value, gas, data] as const;
  const withdrawalHash = keccak256(
    encodeAbiParameters(parseAbiParameters("uint256,address,address,uint256,uint256,bytes"), withdrawal),
  );
  function log(logIndex: number, address: Address, signature: string, indexed: Hex[], data: Hex) {
    return {
      address,
      data,
      topics: [toEventSelector(signature), ...indexed],
      logIndex,
      removed: false,
      transactionHash: txHash,
      blockHash,
      blockNumber: 50n,
    };
  }
  const logs = [
    pair
      ? log(
          0,
          bridge,
          "ERC20BridgeInitiated(address,address,address,address,uint256,bytes)",
          [padded(pair.l2), padded(pair.l1), padded(sender)],
          encodeAbiParameters(parseAbiParameters("address,uint256,bytes"), [recipient, amount, "0x"]),
        )
      : log(
          0,
          bridge,
          "ETHBridgeInitiated(address,address,uint256,bytes)",
          [padded(sender), padded(recipient)],
          encodeAbiParameters(parseAbiParameters("uint256,bytes"), [amount, "0x"]),
        ),
    log(
      1,
      passer,
      "MessagePassed(uint256,address,address,uint256,uint256,bytes,bytes32)",
      [toHex(nonce, { size: 32 }), padded(messenger), padded(target)],
      encodeAbiParameters(parseAbiParameters("uint256,uint256,bytes,bytes32"), [
        value,
        gas,
        data,
        withdrawalHash,
      ]),
    ),
    log(
      2,
      messenger,
      "SentMessage(address,address,bytes,uint256,uint256)",
      [padded(l1Bridge)],
      encodeAbiParameters(parseAbiParameters("address,bytes,uint256,uint256"), [
        bridge,
        payload,
        nonce + 1n,
        200000n,
      ]),
    ),
    log(3, messenger, "SentMessageExtension1(address,uint256)", [padded(bridge)], toHex(value, { size: 32 })),
  ];
  const receipt = { logs, transactionHash: txHash, blockHash, blockNumber: 50n, status: "success" };
  const slot = keccak256(encodeAbiParameters(parseAbiParameters("bytes32,uint256"), [withdrawalHash, 0n]));
  const leaf = toRlp([("0x20" + keccak256(slot).slice(2)) as Hex, opts.badLeaf ? "0x02" : "0x01"]);
  const proof = {
    address: passer,
    storageHash: keccak256(leaf),
    storageProof: [{ key: slot, value: 1n, proof: [leaf] }],
  };
  const output = [zeroHash, stateRoot, proof.storageHash, blockHash] as const;
  const root = keccak256(encodeAbiParameters(parseAbiParameters("bytes32,bytes32,bytes32,bytes32"), output));
  const gameType = opts.gameType ?? (chainId === 8453 || chainId === 84532 ? 621 : 0);
  const metadata = encodePacked(["uint32", "uint64", "address"], [gameType, 11n, game]);
  const record = { metadata, rootClaim: root, index: 2n, timestamp: 11n, extraData: "0x" };
  const replies: Record<string, unknown> = {
    finalizedWithdrawals: false,
    paused: false,
    anchorStateRegistry: prover,
    numProofSubmitters: 0n,
    proofSubmitters: prover,
    provenWithdrawals: [game, 20n],
    checkWithdrawal: undefined,
    successfulMessages: true,
    disputeGameFactory: sender,
    respectedGameType: gameType,
    gameCount: 3n,
    gameAtIndex: [gameType, 11n, game],
    findLatestGames: [record],
    isGameRespected: true,
    isGameProper: true,
    status: 0,
    l2SequenceNumber: 60n,
    rootClaimByChainId: root,
  };
  const l1 = {
    chain: { id: isProductionChain(chainId) ? 1 : 11155111 },
    getBlock: vi.fn(async () => ({ number: 10n, timestamp: 100n })),
    readContract: vi.fn(async (request: { functionName: string; args?: unknown[] }) => {
      const reply = replies[request.functionName];
      if (!Object.hasOwn(replies, request.functionName)) throw new Error("Unexpected call");
      if (reply instanceof Error) throw reply;
      return reply;
    }),
    call: vi.fn(async () => ({ data: undefined })),
  };
  const l2 = {
    chain: { id: chainId },
    getTransactionReceipt: vi.fn(async () => receipt),
    getProof: vi.fn(async () => proof),
    getBlock: vi.fn(async ({ blockNumber = 100n }: { blockNumber?: bigint }) => ({
      number: blockNumber,
      timestamp: 1000n + 2n * blockNumber,
      stateRoot,
      hash: blockHash,
      transactions: [txHash],
    })),
  };
  const controller = new AbortController();
  const input = {
    chainId,
    hash: txHash,
    l1,
    l2,
    signal: controller.signal,
  } as unknown as WithdrawalInput;
  return {
    input,
    l1,
    l2,
    receipt,
    proof,
    root,
    record,
    withdrawal,
    withdrawalHash,
    output,
    leaf,
    replies,
    controller,
    deployment,
    slot,
    amount,
  };
}

function hemi(chainId: 43111 | 743111 = 43111) {
  const f = fixture(chainId, chainId === 43111 ? { token: "cbBTC" } : {});
  Object.assign(f.replies, {
    l2Oracle: f.deployment.outputOracle,
    provenWithdrawals: [zeroHash, 0n, 0n],
    nextOutputIndex: 3n,
    getL2Output: [f.root, 20n, 60n],
    FINALIZATION_PERIOD_SECONDS: 40n,
  });
  return f;
}

describe("Hemi output oracle withdrawal review", () => {
  it.each([43111, 743111] as const)("proves and claims on the paired portal for %d", async (chainId) => {
    const f = hemi(chainId);
    const proof = await trackOptimism(f.input);
    expect(proof).toMatchObject({
      status: "ready-to-prove",
      symbol: chainId === 43111 ? "cbBTC" : "ETH",
      action: { kind: "prove", tx: { to: f.deployment.portal, value: 0n } },
    });
    expect(decodeFunctionData({ abi: l1Abi, data: proof.action!.tx.data }).args).toEqual([
      f.withdrawal,
      2n,
      f.output,
      [f.leaf],
    ]);
    expect(f.l1.readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: f.deployment.outputOracle,
        functionName: "getL2Output",
        args: [2n],
        blockNumber: 10n,
      }),
    );
    f.replies.provenWithdrawals = [f.root, 60n, 2n];
    expect(await trackOptimism(f.input)).toMatchObject({ status: "proven" });
    f.replies.provenWithdrawals = [f.root, 59n, 2n];
    const claim = await trackOptimism(f.input);
    expect(claim).toMatchObject({
      status: "ready-to-claim",
      action: { kind: "claim", tx: { to: f.deployment.portal, value: 0n } },
    });
    const tx = claim.action!.tx;
    expect(decodeCall(tx.data).signature).toBe(
      "finalizeWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes))",
    );
    expect(decodeFunctionData({ abi: l1Abi, data: tx.data }).args).toEqual([f.withdrawal]);
    expect(f.l1.call).toHaveBeenLastCalledWith({ to: tx.to, data: tx.data, blockNumber: 10n });
    expect(f.l1.readContract.mock.calls.map(([req]) => req.functionName)).not.toContain(
      "anchorStateRegistry",
    );
  });

  it("waits for outputs and permits a new proof only after a root replacement", async () => {
    const f = hemi();
    f.replies.nextOutputIndex = 0n;
    expect((await trackOptimism(f.input)).status).toBe("waiting");
    f.replies.nextOutputIndex = 2n;
    f.replies.getL2Output = [f.root, 25n, 49n];
    expect((await trackOptimism(f.input)).status).toBe("waiting");
    f.replies.provenWithdrawals = [txHash, 30n, 2n];
    expect((await trackOptimism(f.input)).status).toBe("waiting");
    expect(f.l2.getProof).not.toHaveBeenCalled();
    f.replies.nextOutputIndex = 3n;
    f.replies.getL2Output = [f.root, 80n, 60n];
    expect((await trackOptimism(f.input)).status).toBe("ready-to-prove");
    f.replies.provenWithdrawals = [f.root, 30n, 2n];
    expect((await trackOptimism(f.input)).status).toBe("proven");
  });

  it("rejects another oracle, a bad root, or a reverted claim simulation", async () => {
    const f = hemi();
    f.replies.l2Oracle = sender;
    await expect(trackOptimism(f.input)).rejects.toThrow(/oracle/);
    f.replies.l2Oracle = f.deployment.outputOracle;
    f.replies.getL2Output = [txHash, 30n, 60n];
    await expect(trackOptimism(f.input)).rejects.toThrow(/output root/);
    f.replies.getL2Output = [f.root, 30n, 60n];
    f.replies.provenWithdrawals = [f.root, 35n, 2n];
    f.l1.call.mockRejectedValueOnce(new Error("reverted"));
    await expect(trackOptimism(f.input)).rejects.toThrow(/verify/);
  });
});

describe("Standard Bridge withdrawal review", () => {
  it.each([
    10, 11155420, 8453, 84532, 130, 1301, 7777777, 999999999, 480, 4801, 34443, 919, 57073, 763373, 1868,
    1946, 360, 11011, 1750, 1740, 5371, 5373, 288, 28882,
  ] as const)("constructs a proof only for the paired L1 portal from chain %d", async (id) => {
    const f = fixture(id, id === 288 ? { gameType: 1 } : {});
    const report = await trackOptimism(f.input);
    expect(report).toMatchObject({
      status: "ready-to-prove",
      recipient,
      sender,
      amount: f.amount,
      symbol: "ETH",
      decimals: 18,
      messageHash: f.withdrawalHash,
      action: { kind: "prove", tx: { to: f.deployment.portal, value: 0n } },
    });
    const tx = report.action!.tx;
    expect(f.l2.getProof).toHaveBeenCalledWith({
      address: passer,
      storageKeys: [f.slot],
      blockNumber: 60n,
    });
    expect(f.l1.call).toHaveBeenCalledWith({ to: tx.to, data: tx.data, blockNumber: 10n });
    const decoded = decodeFunctionData({ abi: l1Abi, data: tx.data });
    expect(decodeCall(tx.data).signature).toBe(
      "proveWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes),uint256,(bytes32,bytes32,bytes32,bytes32),bytes[])",
    );
    expect(decoded.functionName).toBe("proveWithdrawalTransaction");
    expect(decoded.args).toEqual([f.withdrawal, 2n, f.output, [f.leaf]]);
  });

  it.each([
    [8453, "USDbC", "USDC", 6],
    [7777777, "USDzC", "USDC", 6],
    [480, "WBTC", "WBTC", 8],
    [34443, "DAI", "DAI", 18],
    [57073, "rETH", "rETH", 18],
    [1868, "rETH", "rETH", 18],
  ] as const)(
    "uses the L1 output symbol and an external proof for a %i %s claim",
    async (id, token, symbol, decimals) => {
      const f = fixture(id, { token });
      f.replies.numProofSubmitters = 1n;
      const report = await trackOptimism(f.input);
      expect(report).toMatchObject({
        status: "ready-to-claim",
        recipient,
        sender,
        symbol,
        decimals,
        amount: f.amount,
        action: { kind: "claim", tx: { to: f.deployment.portal, value: 0n } },
      });
      const decoded = decodeFunctionData({ abi: l1Abi, data: report.action!.tx.data });
      expect(decodeCall(report.action!.tx.data).signature).toBe(
        "finalizeWithdrawalTransactionExternalProof((uint256,address,address,uint256,uint256,bytes),address)",
      );
      expect(decoded.functionName).toBe("finalizeWithdrawalTransactionExternalProof");
      expect(decoded.args).toEqual([f.withdrawal, prover]);
      expect(f.l2.getProof).not.toHaveBeenCalled();
    },
  );

  it("uses the per-chain root of a super game at the exact matching timestamp", async () => {
    const f = fixture(130, { gameType: 5, token: "DAI" });
    f.record.rootClaim = zeroHash;
    f.replies.l2SequenceNumber = 1120n;
    const report = await trackOptimism(f.input);
    expect(report.status).toBe("ready-to-prove");
    expect(f.l1.readContract).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: "rootClaimByChainId", args: [130n] }),
    );
    expect(f.l2.getProof).toHaveBeenCalledWith(expect.objectContaining({ blockNumber: 60n }));
  });

  it("distinguishes a pending L2 transaction, a failed transaction and an uncovered block", async () => {
    const f = fixture();
    f.l2.getTransactionReceipt.mockRejectedValueOnce(new TransactionReceiptNotFoundError({ hash: txHash }));
    expect((await trackOptimism(f.input)).status).toBe("pending");
    f.receipt.status = "reverted";
    expect((await trackOptimism(f.input)).status).toBe("failed");
    f.receipt.status = "success";
    f.replies.l2SequenceNumber = 49n;
    expect((await trackOptimism(f.input)).status).toBe("waiting");
    expect(f.l2.getProof).not.toHaveBeenCalled();
  });

  it("honors a manually selected proof and never turns a transport error into readiness", async () => {
    const f = fixture();
    f.input.proofSubmitter = prover;
    f.replies.checkWithdrawal = new ContractFunctionRevertedError({
      abi: [],
      functionName: "checkWithdrawal",
      message: "Not mature",
    });
    const report = await trackOptimism(f.input);
    expect(report.status).toBe("proven");
    expect(report.action).toBeUndefined();
    expect(f.l1.readContract).not.toHaveBeenCalledWith(
      expect.objectContaining({ functionName: "numProofSubmitters" }),
    );
    f.replies.checkWithdrawal = new Error("private RPC URL");
    await expect(trackOptimism(f.input)).rejects.toThrow(/Could not verify/);
    f.replies.provenWithdrawals = [zeroAddress, 0n];
    await expect(trackOptimism(f.input)).rejects.toThrow(/No proof/);
  });

  it("checks successful relay separately from portal finalization", async () => {
    const f = fixture();
    f.replies.finalizedWithdrawals = true;
    expect((await trackOptimism(f.input)).status).toBe("claimed");
    f.replies.successfulMessages = false;
    const report = await trackOptimism(f.input);
    expect(report.status).toBe("failed");
    expect(report.action).toBeUndefined();
    expect(f.l2.getProof).not.toHaveBeenCalled();
  });

  it("rejects unlinked calls, arbitrary targets and unsupported tokens before reading L1", async () => {
    for (const f of [
      fixture(10, { target: sender }),
      fixture(10, { l1Bridge: recipient }),
      fixture(10, { amountMismatch: true }),
      fixture(8453, { token: "USDbC", invalidToken: true }),
    ]) {
      await expect(trackOptimism(f.input)).rejects.toThrow();
      expect(f.l1.getBlock).not.toHaveBeenCalled();
    }
    const f = fixture();
    f.receipt.logs[2].data = "0x";
    await expect(trackOptimism(f.input)).rejects.toThrow();
    f.receipt.logs[1].address = recipient;
    await expect(trackOptimism(f.input)).rejects.toThrow();
  });

  it("rejects bridge or messenger events on the wrong side of MessagePassed", async () => {
    const f = fixture();
    f.receipt.logs[0].logIndex = 4;
    await expect(trackOptimism(f.input)).rejects.toThrow(/consistent/);
    f.receipt.logs[0].logIndex = 0;
    f.receipt.logs[1].logIndex = 4;
    await expect(trackOptimism(f.input)).rejects.toThrow(/consistent/);
    expect(f.l1.getBlock).not.toHaveBeenCalled();
  });

  it("withholds drafts for wrong chains, incorrect receipts, cancellation or duplicate messages", async () => {
    const f = fixture();
    f.l1.chain.id = 11155111;
    await expect(trackOptimism(f.input)).rejects.toThrow(/network/);
    f.l1.chain.id = 1;
    f.receipt.transactionHash = zeroHash;
    await expect(trackOptimism(f.input)).rejects.toThrow(/receipt/);
    f.receipt.transactionHash = txHash;
    f.receipt.logs.push(f.receipt.logs[1]);
    await expect(trackOptimism(f.input)).rejects.toThrow();
    f.controller.abort();
    await expect(trackOptimism(f.input)).rejects.toThrow(/cancelled/);
    expect(f.l1.call).not.toHaveBeenCalled();
  });

  it("validates game identity, root, proof inclusion, slot and receipt value before preflight", async () => {
    const f = fixture();
    f.record.rootClaim = zeroHash;
    await expect(trackOptimism(f.input)).rejects.toThrow(/output root/);
    f.record.rootClaim = f.root;
    f.proof.storageProof[0].value = 0n;
    await expect(trackOptimism(f.input)).rejects.toThrow(/did not prove/);
    f.proof.storageProof[0].value = 1n;
    f.proof.storageProof[0].key = zeroHash;
    await expect(trackOptimism(f.input)).rejects.toThrow(/did not prove/);
    f.replies.gameAtIndex = [0, 11n, recipient];
    await expect(trackOptimism(f.input)).rejects.toThrow(/game/);
    expect(f.l1.call).not.toHaveBeenCalled();
    const bad = fixture(10, { badLeaf: true });
    await expect(trackOptimism(bad.input)).rejects.toThrow(/message passer/);
    expect(bad.l1.call).not.toHaveBeenCalled();
  });

  it("checks the portal result and refuses a failed preflight", async () => {
    const f = fixture();
    f.l1.call.mockRejectedValueOnce(new Error("private endpoint"));
    await expect(trackOptimism(f.input)).rejects.toThrow(/Could not verify/);
    f.replies.paused = true;
    expect((await trackOptimism(f.input)).status).toBe("waiting");
    f.replies.paused = false;
    f.replies.status = 1;
    expect((await trackOptimism(f.input)).status).toBe("waiting");
  });
});
