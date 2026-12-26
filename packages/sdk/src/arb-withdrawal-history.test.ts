import { arbGateways, arbTokenPairs } from "@txcanvas/core";
import {
  concatHex,
  padHex,
  toHex,
  toEventSelector,
  toFunctionSelector,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { arbitrumFixture } from "./fixtures/arb-withdrawal";
import { verifyArbWithdrawal } from "./arb-withdrawal";

const word = (n: bigint) => toHex(n, { size: 32 });
const payment = word(901n);
const sourceUrl = "https://rollup.invalid/";
const destinationUrl = "https://parent.invalid/";

function setup(chain: 42161 | 421614 = 42161, token = false) {
  const f = arbitrumFixture(chain, token);
  const recipient = f.recipient as Address;
  const sender = f.sender as Address;
  f.state.spent = true;
  const input: Parameters<typeof verifyArbWithdrawal>[0] = {
    source: chain,
    destination: chain === 42161 ? 1 : 11155111,
    hash: f.input.hash,
    sourceUrl,
    destinationUrl,
    confirmed: true,
    offline: false,
    signal: f.input.signal,
  };
  const block = { hash: word(900n), number: "0x80", transactions: [payment] };
  const common = {
    blockHash: block.hash,
    blockNumber: block.number,
    transactionIndex: "0x0",
    type: "0x2",
    from: f.sender,
    to: f.outbox,
  };
  const transaction = { ...common, hash: payment, input: f.data, value: "0x0" };
  function event(address: Address, name: string, index: bigint, data: Hex, ...topics: Hex[]) {
    return {
      ...common,
      address,
      topics: [toEventSelector(name), ...topics],
      transactionHash: payment,
      removed: false,
      logIndex: toHex(index),
      data,
    };
  }
  const out = event(
    f.outbox as Address,
    "OutBoxTransactionExecuted(address,address,uint256,uint256)",
    3n,
    word(2n),
    padHex(token ? arbGateways.l1 : recipient),
    padHex(token ? arbGateways.l2 : sender),
    zeroHash,
  );
  const tokenAddress = arbTokenPairs[0].l1;
  const logs = [out];
  if (token)
    logs.push(
      event(
        tokenAddress,
        "Transfer(address,address,uint256)",
        4n,
        word(f.amount),
        padHex(arbGateways.l1),
        padHex(recipient),
      ),
      event(
        arbGateways.l1,
        "WithdrawalFinalized(address,address,address,uint256,uint256)",
        5n,
        concatHex([padHex(tokenAddress), word(f.amount)]),
        padHex(sender),
        padHex(recipient),
        word(1n),
      ),
    );
  const receipt = { ...common, transactionHash: payment, logs, status: "0x1" };
  const state = { head: 256n, locator: [out], wrongChain: false };
  const ranges: Array<{ fromBlock: Hex; toBlock: Hex; topics: Hex[] }> = [];
  let probes = 0;
  const send = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const { method, id, params } = body;
    function reply(result: unknown) {
      return Response.json({ jsonrpc: "2.0", id, result });
    }
    if (url === sourceUrl) return reply(f.replyL2(body));
    if (url !== destinationUrl) throw Error("Unexpected endpoint");
    if (method === "eth_chainId" && state.wrongChain) return reply("0xa");
    if (method === "eth_blockNumber") return reply(toHex(state.head));
    if (method === "eth_getTransactionReceipt" && params[0] === payment) return reply(receipt);
    if (method === "eth_getTransactionByHash" && params[0] === payment) return reply(transaction);
    if (method === "eth_getBlockByNumber" && params[0] === block.number) return reply(block);
    if (method === "eth_getLogs" && params[0].address.toLowerCase() === f.outbox) {
      const filter = params[0];
      ranges.push(filter);
      return reply(
        state.locator.filter(
          (log) =>
            BigInt(log.blockNumber) >= BigInt(filter.fromBlock) &&
            BigInt(log.blockNumber) <= BigInt(filter.toBlock),
        ),
      );
    }
    if (method === "eth_call") {
      if (params[1] === toHex(state.head)) params[1] = "0x100";
      else if (params[0].data === concatHex([toFunctionSelector("isSpent(uint256)"), word(2n)])) {
        probes++;
        return reply(BigInt(params[1]) >= BigInt(block.number) ? word(1n) : zeroHash);
      }
    }
    return reply(f.replyL1(body));
  });
  vi.stubGlobal("fetch", send);
  return { input, f, block, receipt, transaction, out, state, ranges, send, probes: () => probes };
}
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Arbitrum Outbox history", () => {
  it.each([42161, 421614] as const)(
    "verifies a direct native withdrawal by message position on %s",
    async (chain) => {
      const { input, f, state, out, ranges } = setup(chain);
      state.locator.unshift({ ...out, data: word(33n), logIndex: "0x1" });
      const result = await verifyArbWithdrawal(input);
      expect(result).toMatchObject({
        status: "delivered",
        amount: f.amount,
        recipient: f.recipient,
        symbol: "ETH",
        destinationHash: payment,
      });
      expect(ranges).toEqual([
        { address: expect.any(String), fromBlock: "0x2c", toBlock: "0x100", topics: out.topics },
      ]);
      expect(result).not.toHaveProperty("action");
    },
  );
  it("compares the gateway payout with the burn and its distinct exit number", async () => {
    const { input, receipt, f, ranges } = setup(42161, true);
    input.destinationHash = payment;
    await expect(verifyArbWithdrawal(input)).resolves.toMatchObject({
      status: "delivered",
      symbol: "WBTC",
      recipient: f.recipient,
      amount: f.amount,
      destinationHash: payment,
    });
    expect(ranges).toHaveLength(0);
    receipt.logs[2].topics[3] = word(2n);
    await expect(verifyArbWithdrawal(input)).rejects.toThrow();
    receipt.logs.splice(1);
    await expect(verifyArbWithdrawal(input)).resolves.toMatchObject({ status: "executed" });
  });
  it("uses a bounded historical search only on request and never infers payment from spent", async () => {
    const { state, input, probes, ranges } = setup();
    state.head = 30_000_000n;
    await expect(verifyArbWithdrawal({ ...input, historical: false })).resolves.toMatchObject({
      status: "executed",
    });
    expect(probes()).toBe(0);
    expect(ranges).toHaveLength(1);
    await expect(verifyArbWithdrawal(input)).resolves.toMatchObject({
      status: "delivered",
      destinationHash: payment,
    });
    expect(probes()).toBeGreaterThan(0);
    expect(probes()).toBeLessThanOrEqual(22);
    expect(ranges).toHaveLength(3);
    expect(ranges.every((range) => BigInt(range.toBlock) - BigInt(range.fromBlock) < 1000n)).toBe(true);
  });
  it("withholds the draft and does not disclose hashes without consent and matching networks", async () => {
    const { input, state, send, f, ranges } = setup();
    for (const change of [
      { offline: true },
      { confirmed: false },
      { destinationHash: zeroHash },
      { signal: AbortSignal.abort() },
    ]) {
      await expect(verifyArbWithdrawal({ ...input, ...change })).rejects.toThrow();
    }
    expect(send).not.toHaveBeenCalled();
    state.wrongChain = true;
    await expect(verifyArbWithdrawal(input)).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(2);
    state.wrongChain = false;
    f.state.spent = false;
    const result = await verifyArbWithdrawal(input);
    expect(result.status).toBe("ready-to-claim");
    expect(result).not.toHaveProperty("action");
    expect(ranges).toHaveLength(0);
    await expect(verifyArbWithdrawal({ ...input, destinationHash: payment })).rejects.toThrow();
  });
  it("rejects stale locators, removed or duplicate logs, wrong proof and orphaned blocks", async () => {
    const { input, state, out, transaction, block, receipt } = setup();
    for (const locator of [
      [{ ...out, removed: true }],
      [{ ...out, blockHash: word(3n) }],
      [out, { ...out, logIndex: toHex(7) }],
    ]) {
      state.locator = locator;
      await expect(verifyArbWithdrawal(input)).rejects.toThrow();
    }
    state.locator = [out];
    transaction.input = concatHex([transaction.input, "0x00"]);
    await expect(verifyArbWithdrawal(input)).rejects.toThrow();
    transaction.to = receipt.to = arbGateways.l1.toLowerCase() as typeof transaction.to;
    await expect(verifyArbWithdrawal(input)).resolves.toMatchObject({ status: "executed" });
    block.transactions = [];
    await expect(verifyArbWithdrawal(input)).rejects.toThrow();
  });
});
