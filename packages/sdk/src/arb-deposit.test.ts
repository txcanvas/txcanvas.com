import { arbGateways, arbTokenPairs, buildArbTokenDeposit } from "@txcanvas/core";
import {
  concatHex,
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  padHex,
  parseAbi,
  parseAbiParameters,
  toEventSelector,
  toFunctionSelector,
  toHex,
  toRlp,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyArbDeposit } from "./arb-deposit";

const sender = "0x1111111111111111111111111111111111111111";
const recipient = "0x2222222222222222222222222222222222222222";
const amount = 100n;
const word = (n: bigint) => toHex(n, { size: 32 });
const hash = word(777n);
const index = word(9n);
const retry = word(17n);
const retryable = "0x000000000000000000000000000000000000006e";
const sourceUrl = "https://source.invalid/";
const destinationUrl = "https://destination.invalid/";
const transfer = "Transfer(address,address,uint256)";
function event(address: Address, signature: string, data: Hex, ...topics: Hex[]) {
  return { address, topics: [toEventSelector(signature), ...topics], data };
}
function tx(
  n: number,
  txHash: Hex,
  type: Hex,
  from: Address,
  to: Address,
  input: Hex,
  value: bigint,
  events: ReturnType<typeof event>[],
) {
  const blockHash = word(BigInt(2000 + n));
  const blockNumber = toHex(n);
  const fields = { blockHash, blockNumber, transactionIndex: "0x0" };
  const logs = events.map((entry, i) => ({
    ...entry,
    ...fields,
    transactionHash: txHash,
    removed: false,
    logIndex: toHex(i),
  }));
  return {
    block: { hash: blockHash, number: blockNumber, transactions: [txHash] },
    result: {
      hash: txHash,
      ...fields,
      from,
      to,
      input,
      value: toHex(value),
      type,
      ticketId: undefined as Hex | undefined,
      requestId: undefined as Hex | undefined,
    },
    receipt: { transactionHash: txHash, ...fields, status: "0x1", from, to, type, logs },
  };
}

function setup(sepolia = false) {
  const source = sepolia ? 11155111 : 1;
  const destination = sepolia ? 421614 : 42161;
  const inbox = sepolia
    ? "0xaAe29B0366299461418F5324a79Afc425BE5ae21"
    : "0x4Dbd4fc535Ac27206064B68FfCf827b0A60BAB3f";
  const bridge = sepolia
    ? "0x38f918D0E9F1b721EDaA41302E399fa1B79333a9"
    : "0x8315177aB297bA92A06054cE80a67Ed4DBd7ed3a";
  const input: Parameters<typeof verifyArbDeposit>[0] = {
    source,
    destination,
    hash,
    sourceUrl,
    destinationUrl,
    confirmed: true,
    offline: false,
    signal: new AbortController().signal,
  };
  const entries: ReturnType<typeof tx>[] = [];
  const lookup = {
    head: 50n,
    scheduledAt: 10n,
    logs: [] as ReturnType<typeof tx>["receipt"]["logs"],
    probes: 0,
    windows: 0,
    wrongRevert: false,
  };
  const send = vi.fn(async (url: string, init: RequestInit) => {
    const { method, id, params } = JSON.parse(String(init.body));
    const isSource = url === sourceUrl;
    const matching = entries.filter((item) => (item.result.hash === hash) === isSource);
    const item = matching.find((item) => item.result.hash === params[0]);
    let result: unknown;
    if (method === "eth_chainId") result = toHex(isSource ? source : destination);
    else if (method === "eth_getTransactionReceipt") result = item?.receipt ?? null;
    else if (method === "eth_getBlockByNumber")
      result = matching.find((item) => item.result.blockNumber === params[0])?.block;
    else if (method === "eth_getTransactionByHash") result = item?.result;
    else if (method === "eth_blockNumber" && !isSource) result = toHex(lookup.head);
    else if (method === "eth_getLogs" && !isSource) {
      lookup.windows++;
      const [filter] = params;
      expect(filter.address.toLowerCase()).toBe(retryable);
      expect(filter.topics).toEqual(lookup.logs[0].topics.slice(0, 2));
      expect(BigInt(filter.toBlock) - BigInt(filter.fromBlock)).toBeLessThan(1000n);
      result = lookup.logs.filter(
        (log) =>
          BigInt(log.blockNumber) >= BigInt(filter.fromBlock) &&
          BigInt(log.blockNumber) <= BigInt(filter.toBlock),
      );
    } else if (method === "eth_call" && !isSource) {
      lookup.probes++;
      expect(params[0].data).toBe(
        concatHex([toFunctionSelector("getTimeout(bytes32)"), lookup.logs[0].topics[1]]),
      );
      if (BigInt(params[1]) >= lookup.scheduledAt)
        return Response.json({
          jsonrpc: "2.0",
          id,
          error: { code: 3, data: lookup.wrongRevert ? "0x" : toFunctionSelector("NoTicketWithID()") },
        });
      result = word(1_800_000_000n);
    } else throw new Error("Unexpected deposit request");
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  vi.stubGlobal("fetch", send);
  function message(kind: number, poster: Address, body: Hex) {
    return [
      event(
        bridge,
        "MessageDelivered(uint256,bytes32,address,uint8,address,bytes32,uint256,uint64)",
        encodeAbiParameters(parseAbiParameters("address,uint8,address,bytes32,uint256,uint64"), [
          inbox,
          kind,
          poster,
          keccak256(body),
          1n,
          45n,
        ]),
        index,
        zeroHash,
      ),
      event(
        inbox,
        "InboxMessageDelivered(uint256,bytes)",
        encodeAbiParameters(parseAbiParameters("bytes"), [body]),
        index,
      ),
    ];
  }
  function eth() {
    const poster = "0x2222111111111111111111111111111111112222";
    const body = concatHex([sender, word(amount)]);
    const sent = tx(
      5,
      hash,
      "0x2",
      sender,
      inbox,
      toFunctionSelector("depositEth()"),
      amount,
      message(12, poster, body),
    );
    // Independently serialized typed transaction with 32-byte request ID.
    const prefix = sepolia ? "0x64f85083066eee" : "0x64f84f82a4b1";
    const id = keccak256(concatHex([prefix, "0xa0", index, "0x94", poster, "0x94", sender, "0x64"]));
    const paid = tx(12, id, "0x64", poster, sender, "0x", amount, []);
    paid.result.requestId = index;
    entries.push(sent, paid);
    return { sent, paid, id };
  }
  function token(pair = arbTokenPairs[0]) {
    const poster = "0xb4b8b6f88361f48403514059f1f16c8e78d61ffd";
    const { tx: request, maxCost } = buildArbTokenDeposit({
      pair,
      amount,
      recipient,
      fees: { maxFeeGwei: "0.000000002", gasLimit: "50000", maxSubmissionCostWei: "1000" },
    });
    const data = encodeFunctionData({
      abi: parseAbi(["function finalizeInboundTransfer(address,address,address,uint256,bytes)"]),
      args: [
        pair.l1,
        sender,
        recipient,
        amount,
        encodeAbiParameters(parseAbiParameters("bytes,bytes"), ["0x1234", "0x"]),
      ],
    });
    const body = concatHex([
      padHex(arbGateways.l2),
      zeroHash,
      word(maxCost),
      word(1000n),
      padHex(recipient),
      padHex(sender),
      word(50000n),
      word(2n),
      word(BigInt((data.length - 2) / 2)),
      data,
    ]);
    const sent = tx(7, hash, "0x2", sender, arbGateways.l1Router, request.data, maxCost, [
      event(pair.l1, transfer, word(amount), padHex(sender), padHex(arbGateways.l1)),
      ...message(9, poster, body),
      event(
        arbGateways.l1,
        "DepositInitiated(address,address,address,uint256,uint256)",
        encodeAbiParameters(parseAbiParameters("address,uint256"), [pair.l1, amount]),
        padHex(sender),
        padHex(recipient),
        index,
      ),
    ]);
    const id = keccak256(
      concatHex([
        "0x69",
        toRlp([
          "0xa4b1",
          index,
          poster,
          "0x01",
          "0x018a88",
          "0x02",
          "0xc350",
          arbGateways.l2,
          "0x",
          sender,
          "0x03e8",
          recipient,
          data,
        ]),
      ]),
    );
    const created = tx(9, id, "0x69", poster, retryable, "0x", 0n, [
      event(retryable, "TicketCreated(bytes32)", "0x", id),
      event(
        retryable,
        "RedeemScheduled(bytes32,bytes32,uint64,uint64,address,uint256,uint256)",
        concatHex([word(50000n), padHex(sender), word(2n), zeroHash]),
        id,
        retry,
        zeroHash,
      ),
    ]);
    const paid = tx(10, retry, "0x68", poster, arbGateways.l2, data, 0n, [
      event(pair.l2, transfer, word(amount), zeroHash, padHex(recipient)),
      event(
        arbGateways.l2,
        "DepositFinalized(address,address,address,uint256)",
        word(amount),
        padHex(pair.l1),
        padHex(sender),
        padHex(recipient),
      ),
    ]);
    paid.result.ticketId = id;
    entries.push(sent, created, paid);
    return { id, sent, created, paid };
  }
  function retried(failed = false) {
    const { created, paid } = token();
    const log = created.receipt.logs.pop()!;
    const manual = tx(10, word(80n), "0x2", sender, retryable, "0x", 0n, [log]);
    manual.block.transactions.push(retry);
    paid.receipt.transactionIndex = paid.result.transactionIndex = "0x1";
    for (const mint of paid.receipt.logs) mint.transactionIndex = "0x1";
    entries.splice(2, 0, manual);
    lookup.logs = manual.receipt.logs;
    if (failed) {
      const reverted = tx(
        9,
        word(42n),
        "0x68",
        paid.receipt.from,
        paid.receipt.to,
        paid.result.input,
        0n,
        [],
      );
      created.block.transactions.push(word(42n));
      reverted.receipt.transactionIndex = reverted.result.transactionIndex = "0x1";
      reverted.receipt.status = "0x0";
      reverted.result.ticketId = paid.result.ticketId;
      created.receipt.logs.push({ ...log, topics: [...log.topics.slice(0, 2), word(42n), zeroHash] });
      entries.push(reverted);
    }
    return { manual, paid };
  }
  return { send, input, entries, eth, token, lookup, retried };
}

afterEach(() => {
  vi.unstubAllGlobals();
});
describe("Arbitrum Nitro deposit discovery", () => {
  it.each([false, true])("finds the native deposit by its source hash (Sepolia %s)", async (sepolia) => {
    const { input, eth, send } = setup(sepolia);
    const { id } = eth();
    await expect(verifyArbDeposit(input)).resolves.toMatchObject({
      status: "delivered",
      symbol: "ETH",
      amount,
      recipient: sender,
      sender,
      destinationHash: id,
      decimals: 18,
    });
    expect(send).toHaveBeenCalledTimes(8);
  });
  it.each(arbTokenPairs)("follows the $symbol ticket through automatic redemption", async (pair) => {
    const { input, token, send } = setup();
    token(pair);
    await expect(verifyArbDeposit(input)).resolves.toMatchObject({
      status: "delivered",
      symbol: pair.symbol,
      decimals: pair.decimals,
      recipient,
      sender,
      amount,
      destinationHash: retry,
    });
    expect(send).toHaveBeenCalledTimes(10);
  });
  it("requires consent, a supported route, a valid URL and a fresh signal before any requests", async () => {
    const { input, send } = setup();
    for (const change of [
      { offline: true },
      { confirmed: false },
      { hash: zeroHash },
      { destinationUrl: "http://other.invalid/" },
      { signal: AbortSignal.abort() },
    ]) {
      await expect(verifyArbDeposit({ ...input, ...change })).rejects.toThrow();
    }
    await expect(verifyArbDeposit({ ...input, source: 11155111 })).rejects.toThrow(/route/);
    expect(send).not.toHaveBeenCalled();
    await expect(verifyArbDeposit({ ...input, source: 11155111, destination: 421614 })).rejects.toThrow(
      /networks/,
    );
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("keeps missing receipts pending, reports reverts and rejects orphan blocks", async () => {
    const { input, entries, eth } = setup();
    await expect(verifyArbDeposit(input)).resolves.toMatchObject({ status: "pending" });
    const { sent, paid, id } = eth();
    paid.block.hash = word(7n);
    await expect(verifyArbDeposit(input)).rejects.toThrow(/current block/);
    entries.pop();
    await expect(verifyArbDeposit(input)).resolves.toMatchObject({ status: "pending", destinationHash: id });
    sent.receipt.status = "0x0";
    await expect(verifyArbDeposit(input)).resolves.toMatchObject({ status: "failed" });
  });
  it("rejects a mismatched candidate, transfer amount or Inbox commitment", async () => {
    const { input, eth } = setup();
    const { sent, paid } = eth();
    await expect(verifyArbDeposit({ ...input, destinationHash: retry })).rejects.toThrow(/differs/);
    paid.result.value = "0x2";
    await expect(verifyArbDeposit(input)).rejects.toThrow(/amount/);
    sent.receipt.logs[1].data = encodeAbiParameters(parseAbiParameters("bytes"), ["0x1234"]);
    await expect(verifyArbDeposit(input)).rejects.toThrow(/commitment/);
  });
  it("accepts only a later redemption in the same canonical ticket block", async () => {
    const { input, token } = setup();
    const { created, paid } = token();
    const { blockHash, blockNumber } = created.receipt;
    const fields = { blockHash, blockNumber, transactionIndex: "0x1" };
    created.block.transactions.push(retry);
    Object.assign(paid.result, fields);
    Object.assign(paid.receipt, fields);
    for (const log of paid.receipt.logs) Object.assign(log, fields);
    await expect(verifyArbDeposit(input)).resolves.toMatchObject({ status: "delivered" });
    created.block.transactions.reverse();
    for (const [i, entry] of [paid, created].entries()) {
      entry.receipt.transactionIndex = entry.result.transactionIndex = toHex(i);
      for (const log of entry.receipt.logs) log.transactionIndex = toHex(i);
    }
    await expect(verifyArbDeposit(input)).rejects.toThrow(/retry transaction/);
  });
  it.each([true, false])(
    "locates a later retry, including after a failed auto attempt (%s)",
    async (failed) => {
      const { input, retried, lookup } = setup();
      retried(failed);
      await expect(verifyArbDeposit(input)).resolves.toMatchObject({
        status: failed ? "failed" : "executed",
      });
      expect(lookup.windows).toBe(0);
      await expect(verifyArbDeposit({ ...input, discover: true, historical: false })).resolves.toMatchObject({
        status: "delivered",
        destinationHash: retry,
      });
      expect(lookup.windows).toBe(1);
      expect(lookup.probes).toBe(0);
    },
  );
  it("bounds old retry searches and rejects unknown revert data and stale schedule metadata", async () => {
    const { input, retried, lookup } = setup();
    retried();
    input.discover = true;
    lookup.head = 310_000_000n;
    await expect(verifyArbDeposit({ ...input, historical: false })).resolves.toMatchObject({
      status: "executed",
    });
    expect(lookup.probes).toBe(0);
    await expect(verifyArbDeposit(input)).resolves.toMatchObject({
      status: "delivered",
      destinationHash: retry,
    });
    expect(lookup.probes).toBeGreaterThan(1);
    expect(lookup.probes).toBeLessThanOrEqual(22);
    expect(lookup.windows).toBe(3);
    lookup.wrongRevert = true;
    await expect(verifyArbDeposit(input)).rejects.toThrow(/historical ticket/);
    lookup.head = 20n;
    lookup.logs = [{ ...lookup.logs[0], blockHash: word(333n) }];
    await expect(verifyArbDeposit(input)).rejects.toThrow(/differs/);
  });
  it("requires a matching ticket for later redemption outside the original schedule", async () => {
    const { input, token } = setup();
    const { created, paid } = token();
    created.receipt.logs.pop();
    await expect(verifyArbDeposit(input)).resolves.toMatchObject({ status: "executed" });
    await expect(verifyArbDeposit({ ...input, destinationHash: retry })).resolves.toMatchObject({
      status: "delivered",
      destinationHash: retry,
    });
    paid.result.ticketId = word(77n);
    await expect(verifyArbDeposit({ ...input, destinationHash: retry })).rejects.toThrow(/linked/);
  });
  it("keeps execution separate from payment and treats a failed attempt as retryable", async () => {
    const { input, token } = setup();
    const { paid } = token();
    paid.receipt.logs = [];
    paid.result.ticketId = undefined;
    await expect(verifyArbDeposit(input)).resolves.toMatchObject({ status: "executed" });
    paid.receipt.status = "0x0";
    await expect(verifyArbDeposit(input)).resolves.toMatchObject({
      status: "failed",
      detail: expect.stringMatching(/later redemption/),
    });
  });
  it("rejects a forged mint, mismatched schedule, removed event and missing escrow", async () => {
    const { input, token } = setup();
    const { sent, created, paid } = token();
    paid.receipt.logs[0].data = word(amount - 1n);
    await expect(verifyArbDeposit(input)).rejects.toThrow(/mint/);
    created.receipt.logs[1].topics[1] = word(83n);
    await expect(verifyArbDeposit(input)).rejects.toThrow(/redemption/);
    sent.receipt.logs[0].removed = true;
    await expect(verifyArbDeposit(input)).rejects.toThrow(/event/);
    sent.receipt.logs.shift();
    await expect(verifyArbDeposit(input)).rejects.toThrow(/escrow/);
  });
});
