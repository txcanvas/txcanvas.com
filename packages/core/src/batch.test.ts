import { parseTransaction, zeroAddress } from "viem";
import { describe, expect, it } from "vitest";
import { supportedChains } from "./chains";
import { MAX_BATCH_ROWS, prepareBatch, type BatchInput } from "./batch";
import { decodeCall } from "./calldata";
import { inspectSigningFile } from "./inspect";

const first = "0x1111111111111111111111111111111111111111";
const second = "0x2222222222222222222222222222222222222222";
const destination = "0x3333333333333333333333333333333333333333";
const token = { address: "0x4444444444444444444444444444444444444444", decimals: 6 };
const fees = { gasLimit: "80000", maxFeeGwei: "30", priorityFeeGwei: "1.5" };
const distribute: BatchInput = {
  mode: "distribute",
  chainId: 11155111,
  startNonce: "0",
  csv: 'recipient,amount\r\n"' + first + '","1"\r\n\r\n' + second + "\t0.000000000000000001\n",
  fees,
};
const collect: BatchInput = {
  mode: "collect",
  chainId: 1,
  destination,
  csv: "source,amount,nonce\n" + first + ",0.1,9\n" + second + ",0.000001,0",
  fees,
};

describe("offline batch plans", () => {
  it("preserves line order, exact wei totals and sequential nonces across blank lines", () => {
    const plan = prepareBatch(distribute);
    expect(plan.totalAmount).toBe(1_000_000_000_000_000_001n);
    expect(plan.maxGasCost).toBe(4_800_000_000_000_000n);
    expect(plan.items.map(({ line, recipient, fees }) => [line, recipient, fees.nonce])).toEqual([
      [2, first, "0"],
      [4, second, "1"],
    ]);
    expect(plan.items[1].tx.value).toBe(1n);
  });

  it("targets the token contract and keeps the individual recipients and base units", () => {
    const plan = prepareBatch({
      ...distribute,
      token,
      startNonce: "18",
      csv: first + ",1.25\n" + second + ",2.000001",
    });
    expect(plan.totalAmount).toBe(3_250_001n);
    expect(plan.items[1].fees.nonce).toBe("19");
    for (const { tx, recipient, amount } of plan.items) {
      expect(tx).toMatchObject({ to: token.address, value: 0n });
      expect(decodeCall(tx.data).args).toEqual([recipient, amount.toString()]);
    }
  });

  it("keeps independent source nonces and omits every sender hint from all exports", () => {
    const plan = prepareBatch({ ...collect, token });
    expect(plan.totalAmount).toBe(100_001n);
    expect(plan.items.map(({ source, fees, recipient }) => [source, fees.nonce, recipient])).toEqual([
      [first, "9", destination],
      [second, "0", destination],
    ]);
    expect(JSON.parse(plan.json)).toMatchObject([{ nonce: "0x9" }, { nonce: "0x0" }]);
    for (const source of [first, second]) {
      expect(plan.json).not.toContain(source);
      expect(plan.hexLines).not.toContain(source.slice(2));
    }
    expect(plan.json).not.toContain('"from"');
  });

  it("allows equal nonces for different accounts, including identical unsigned bytes", () => {
    const plan = prepareBatch({ ...collect, csv: first + ",1,0\n" + second + ",1,0" });
    expect(plan.items[0].hex).toBe(plan.items[1].hex);
    expect(plan.items).toHaveLength(2);
    expect(plan.items[1].tx.to).toBe(destination);
  });

  it("round-trips every individual and aggregate file on every supported network", () => {
    for (const chainId of supportedChains.map(({ id }) => id)) {
      for (const input of [distribute, collect, { ...collect, token }]) {
        const plan = prepareBatch({ ...input, chainId });
        expect(JSON.parse(plan.json)).toEqual(plan.items.map(({ json }) => JSON.parse(json)));
        expect(plan.hexLines.split("\n")).toEqual(plan.items.map(({ hex }) => hex));
        for (const item of plan.items) {
          expect(inspectSigningFile(item.json).hex).toBe(item.hex);
          expect(inspectSigningFile(item.hex).tx).toEqual(item.tx);
          expect(parseTransaction(item.hex)).toMatchObject({ chainId, type: "eip1559" });
        }
      }
    }
  });

  it("reports physical CSV line numbers and fails the entire plan for a bad row", () => {
    for (const row of [
      first + ",1",
      "0xabc,1",
      second + ",0",
      zeroAddress + ",1",
      second + ",1.0000000000000000001",
      second + ",1,000",
      second + ",",
      second + "\t\t1",
      second + ",1e6",
    ]) {
      expect(() => prepareBatch({ ...distribute, csv: distribute.csv.split(second)[0] + row })).toThrow(
        /Line 4/,
      );
    }
    expect(() => prepareBatch({ ...collect, csv: destination + ",1,0" })).toThrow(/must differ/);
    expect(() => prepareBatch({ ...collect, csv: first + ",1,0\n" + first + ",1,1" })).toThrow(
      /Duplicate source/,
    );
    expect(() => prepareBatch({ ...collect, csv: first + ",1" })).toThrow(/nonce/);
  });

  it("checks nonce overflows, fees and token precision for every row", () => {
    expect(() => prepareBatch({ ...distribute, startNonce: String(Number.MAX_SAFE_INTEGER) })).toThrow(
      /Line 4.*Nonce/,
    );
    expect(() => prepareBatch({ ...distribute, startNonce: "1.2" })).toThrow(/Nonce/);
    expect(() => prepareBatch({ ...collect, csv: first + ",1,-1" })).toThrow(/Nonce/);
    expect(() => prepareBatch({ ...collect, token, fees: { ...fees, gasLimit: "21000" } })).toThrow(
      /Gas limit/,
    );
    expect(() => prepareBatch({ ...distribute, token })).toThrow(/6 decimal/);
    expect(() => prepareBatch({ ...collect, fees: { ...fees, priorityFeeGwei: "31" } })).toThrow(
      /Priority fee/,
    );
  });

  it("rejects empty and oversized input without silently dropping rows", () => {
    for (const csv of [
      "",
      "\nrecipient,amount\n",
      " ".repeat(131073),
      (first + ",1\n").repeat(MAX_BATCH_ROWS + 1),
    ]) {
      expect(() => prepareBatch({ ...distribute, csv })).toThrow(/at (least|most)/);
    }
  });
});
