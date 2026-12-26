import { afterEach, expect, it, vi } from "vitest";
import {
  encodeAbiParameters,
  encodeEventTopics,
  erc20Abi,
  numberToHex,
  parseAbiParameters,
  toFunctionSelector,
  toHex,
} from "viem";
import { buildAssetCall, safeProposal } from "@txcanvas/core";
import { createSepoliaClient } from "./index";
import { analyzeFees } from "./fees";
import { eventHints } from "./events";
import { simulationPlan } from "./diagnostics";

const a = "0x1111111111111111111111111111111111111111";
const b = "0x2222222222222222222222222222222222222222";
const safe = "0x3333333333333333333333333333333333333333";
const tx = { to: b, data: "0x", value: 1n } as const;
const word = (n: bigint) => ({
  status: "0x1" as const,
  returnData: toHex(n, { size: 32 }),
  gasUsed: "0x5208" as const,
});

it("reports ERC-721 ownership changes and ignores malformed owner values", () => {
  const { tx } = buildAssetCall({ action: "erc721", contract: safe, owner: a, recipient: b, tokenId: "0" });
  const plan = simulationPlan(tx, a, b);
  expect(plan.calls[2].data.slice(0, 10)).toBe(toFunctionSelector("ownerOf(uint256)"));
  const calls = [1n, 2n, BigInt(a), 0n, 1n, 2n, BigInt(b)].map(word);
  expect(plan.decode(calls).changes[2]).toMatchObject({
    kind: "NFT owner",
    tokenId: "0",
    before: BigInt(a),
    after: BigInt(b),
    delta: null,
  });
  calls[6] = word(1n << 160n);
  expect(plan.decode(calls).changes[2].after).toBeNull();
});

it("measures ERC-1155 balances and collection-wide revocation", () => {
  const transfer = buildAssetCall({
    action: "erc1155",
    contract: safe,
    owner: a,
    recipient: b,
    amount: "3",
    tokenId: "16",
  });
  const balances = simulationPlan(transfer.tx, a, b).decode([1n, 2n, 5n, 0n, 0n, 1n, 2n, 2n, 3n].map(word));
  expect(balances.changes[2]).toMatchObject({ kind: "ERC-1155", tokenId: "16", delta: -3n });
  expect(balances.changes[3].delta).toBe(3n);
  const revoke = buildAssetCall({ action: "revokeOperator", contract: safe, spender: b });
  const report = simulationPlan(revoke.tx, a, b).decode([1n, 2n, 1n, 0n, 1n, 2n, 0n].map(word));
  expect(report.changes[2]).toMatchObject({
    kind: "Operator",
    spender: b,
    before: 1n,
    after: 0n,
    delta: null,
  });
});

it("reports recognized events independently of measured balances and bounds excess logs", () => {
  const topics = encodeEventTopics({ abi: erc20Abi, eventName: "Transfer", args: { from: a, to: b } });
  const log = { topics, address: safe, data: numberToHex(10, { size: 32 }) };
  const { events, skipped } = eventHints([
    log,
    { ...log, topics: [...topics, log.data], data: "0x" },
    { ...log, data: "0x01" },
    null,
  ]);
  expect(events[0]).toEqual({
    contract: safe,
    type: "ERC-20 Transfer",
    values: { from: a, to: b, value: "10" },
  });
  expect(events[1]).toMatchObject({ type: "ERC-721 Transfer", values: { tokenId: "10" } });
  expect(skipped).toBe(2);
  expect(eventHints(Array(100).fill(log)).skipped).toBe(36);
});

it("reports integer fee medians and rejects incomplete or inconsistent history", () => {
  const data = {
    oldestBlock: "0x10",
    baseFeePerGas: ["0x3", "0x4", "0x5"],
    reward: [
      ["0x1", "0x2", "0x5"],
      ["0x2", "0x4", "0x7"],
    ],
  };
  expect(analyzeFees(data)).toEqual({ oldest: 16n, latest: 17n, nextBaseFee: 5n, tips: [1n, 3n, 6n] });
  expect(() => analyzeFees({ ...data, reward: [] })).toThrow();
  expect(() => analyzeFees({ ...data, baseFeePerGas: ["0x1"] })).toThrow();
  expect(() =>
    analyzeFees({
      ...data,
      reward: [
        ["0x8", "0x2", "0x5"],
        ["0x2", "0x4", "0x7"],
      ],
    }),
  ).toThrow();
});

afterEach(() => vi.unstubAllGlobals());

it("checks the factory, predicted account code and nonce at the same block", async () => {
  const runtime =
    "0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3";
  const blocks: string[] = [];
  let occupied = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { id, method, params } = await new Request(url, init).json();
    let result;
    if (method === "eth_chainId") result = "0xaa36a7";
    if (method === "eth_blockNumber") result = "0x20";
    if (method === "eth_getCode" || method === "eth_getTransactionCount") {
      blocks.push(params[1]);
      result =
        method === "eth_getCode" ? (params[0] === a || occupied ? "0x" : runtime) : occupied ? "0x1" : "0x0";
    }
    return Response.json({ id, jsonrpc: "2.0", result });
  });
  const client = createSepoliaClient();
  await expect(client.checkDeployment(a)).resolves.toEqual({
    factoryMatches: true,
    vacant: true,
    blockNumber: 32n,
  });
  expect(blocks).toEqual(Array(3).fill("0x20"));
  occupied = true;
  await expect(client.checkDeployment(a)).resolves.toMatchObject({ factoryMatches: false, vacant: false });
});

it("cross-checks the Safe hash and reads all four contract values at one block", async () => {
  const digest = safeProposal({ safe, chainId: 11155111, tx, nonce: "7" }).review.digest;
  const blocks: string[] = [];
  let mismatch = false;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { id, method, params } = await new Request(url, init).json();
    let result;
    if (method === "eth_chainId") result = "0xaa36a7";
    if (method === "eth_blockNumber") result = "0x20";
    if (method === "eth_call") {
      blocks.push(params[1]);
      const selector = params[0].data.slice(0, 10);
      if (selector === toFunctionSelector("getOwners()"))
        result = encodeAbiParameters(parseAbiParameters("address[]"), [[a, b]]);
      else if (selector === toFunctionSelector("getThreshold()")) result = word(2n).returnData;
      else if (selector === toFunctionSelector("nonce()")) result = word(7n).returnData;
      else result = mismatch ? word(0n).returnData : digest;
    }
    return Response.json({ id, jsonrpc: "2.0", result });
  });
  const client = createSepoliaClient();
  await expect(client.readSafe(safe, tx)).resolves.toMatchObject({
    digest,
    accounts: [a, b],
    threshold: 2,
    nonce: "7",
  });
  expect(blocks).toEqual(Array(4).fill("0x20"));
  mismatch = true;
  await expect(client.readSafe(safe, tx)).rejects.toThrow(/verify the Safe/);
});
