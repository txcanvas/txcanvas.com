import {
  decodeAbiParameters,
  keccak256,
  maxUint256,
  parseAbiParameters,
  zeroAddress,
  zeroHash,
  type Hex,
} from "viem";
import { describe, expect, it } from "vitest";
import { supportedChains } from "./chains";
import {
  buildTimelock,
  importWatch,
  MAX_TASK_BYTES,
  prepareWatch,
  watchReady,
  type WatchInput,
} from "./automation";

const action = {
  to: "0x1111111111111111111111111111111111111111",
  valueEth: "1.000000000000000001",
  data: "0x1234",
};
const time: WatchInput = { ...action, condition: "utc", threshold: "2032-02-29T15:00:00Z" };
const status = { blockNumber: 9007199254740993n, gasPrice: 1000000001n };

describe("local task files", () => {
  it.each(supportedChains.map(({ id }) => id))("round-trips only the task fields on chain %d", (chain) => {
    const plan = prepareWatch(time, chain);
    expect(plan.tx.value).toBe(1000000000000000001n);
    expect(JSON.parse(plan.json)).toEqual({ ...time, chainId: chain, version: 1 });
    expect(importWatch(plan.json, chain)).toEqual(plan);
    expect(() => importWatch(plan.json, chain === 1 ? 11155111 : 1)).toThrow(/chain ID/);
  });

  it("requires a real UTC calendar date and inclusive device time", () => {
    const plan = prepareWatch(time, 1);
    const now = Date.parse(time.threshold);
    expect(watchReady(plan, now - 1)).toBe(false);
    expect(watchReady(plan, now)).toBe(true);
    for (const threshold of [
      "2031-02-29T15:00:00Z",
      "2032-01-01T24:00:00Z",
      "2032-01-01",
      "2032-01-01T00:00:00+01:00",
    ]) {
      expect(() => prepareWatch({ ...time, threshold }, 1)).toThrow(/UTC/);
    }
  });

  it("checks block and gas conditions inclusively and without rounding", () => {
    const block = prepareWatch(
      { ...time, condition: "block", threshold: String(status.blockNumber) },
      11155111,
    );
    const gas = prepareWatch({ ...time, condition: "gas", threshold: "1.000000001" }, 1);
    expect(watchReady(block, 0, status)).toBe(true);
    expect(watchReady(block, 0, { ...status, blockNumber: status.blockNumber - 1n })).toBe(false);
    expect(watchReady(gas, 0, status)).toBe(true);
    expect(watchReady(gas, 0, { ...status, gasPrice: status.gasPrice + 1n })).toBe(false);
    expect(() => watchReady(block, 0)).toThrow(/sample/);
    expect(() => watchReady(gas, 0, { ...status, gasPrice: -1n })).toThrow(/sample/);
    for (const threshold of ["0", "-1", ".2", "1e3", "1.0000000001", String(maxUint256)]) {
      expect(() => prepareWatch({ ...time, condition: "gas", threshold }, 1)).toThrow();
    }
    expect(() => prepareWatch({ ...time, condition: "block", threshold: "3.5" }, 1)).toThrow();
  });

  it("rejects malformed, ambiguous, signed and oversized task files", () => {
    const { task, json } = prepareWatch(time, 1);
    for (const patch of [
      { version: 2 },
      { signature: "0x11" },
      { condition: "send" },
      { valueEth: 1 },
      { threshold: "2028-01-01T10:00" },
      { to: zeroAddress },
      { data: "0x1" },
      { data: undefined },
    ])
      expect(() => importWatch(JSON.stringify({ ...task, ...patch }), 1)).toThrow();
    for (const text of [
      json.replace("{", '{"chainId":1,'),
      json.replace("{", '{"\\u0063hainId":1,'),
      json.replace('"chainId": 1', '"chainId": 1.00000000000000001'),
      "null",
      "[1]",
      "",
      "{",
      " ".repeat(MAX_TASK_BYTES + 1),
    ])
      expect(() => importWatch(text, 1)).toThrow();
  });
});

describe("OpenZeppelin TimelockController", () => {
  const lock = {
    ...action,
    controller: "0x2222222222222222222222222222222222222222",
    salt: "0x" + "ab".repeat(32),
    predecessor: "",
    delay: "86400",
    mode: "schedule" as const,
  };

  it("prepares matching schedule and execute IDs, with ETH funded only by the controller", () => {
    const scheduled = buildTimelock(lock);
    const execution = buildTimelock({ ...lock, mode: "execute", delay: "" });
    expect(scheduled.tx.to).toBe(lock.controller);
    expect(scheduled.tx.value).toBe(0n);
    expect(execution.tx.value).toBe(0n);
    expect(scheduled.tx.data.slice(0, 10)).toBe("0x01d5062a");
    expect(execution.tx.data.slice(0, 10)).toBe("0x134008d3");
    const args = ("0x" + execution.tx.data.slice(10)) as Hex;
    expect(scheduled.operationId).toBe(keccak256(args));
    expect(scheduled.operationId).toBe(execution.operationId);
    expect(scheduled.operationId).toBe(buildTimelock({ ...lock, delay: "0" }).operationId);
    expect(scheduled.operationId).not.toBe(buildTimelock({ ...lock, predecessor: lock.salt }).operationId);
    expect(
      decodeAbiParameters(
        parseAbiParameters("address,uint256,bytes,bytes32,bytes32,uint256"),
        ("0x" + scheduled.tx.data.slice(10)) as Hex,
      ),
    ).toEqual([action.to, 1000000000000000001n, action.data, zeroHash, lock.salt, 86400n]);
  });

  it("rejects unusable controller, salt, predecessor and delay inputs", () => {
    for (const patch of [
      { controller: zeroAddress },
      { salt: "0x" },
      { predecessor: "0x01" },
      { delay: "-1" },
      { delay: String(2n ** 64n) },
    ]) {
      expect(() => buildTimelock({ ...lock, ...patch })).toThrow();
    }
  });
});
