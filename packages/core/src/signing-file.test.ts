import { fromRlp, maxUint256, parseTransaction, slice, zeroAddress } from "viem";
import { describe, expect, it } from "vitest";
import { supportedChains } from "./chains";
import {
  buildTransaction,
  buildTransfer,
  prepareSigningFile,
  serializeTransaction,
  type DraftChainId,
  type FeeInput,
} from "./index";

const recipient = "0x1111111111111111111111111111111111111111";
const eth = buildTransfer({ recipient, amount: "0.000000000000000001" });
const erc20 = buildTransfer({
  recipient,
  amount: "1.25",
  token: { address: "0x2222222222222222222222222222222222222222", decimals: 6 },
});
const custom = buildTransaction({ to: recipient, value: "2.000000000000000001", data: "0xff0001" });
const fees: FeeInput = {
  nonce: "42",
  gasLimit: "100000",
  maxFeeGwei: "1.000000001",
  priorityFeeGwei: "0.000000001",
};

describe("offline EIP-1559 export", () => {
  for (const chainId of supportedChains.map(({ id }) => id)) {
    it.each([
      { name: "ETH", tx: eth },
      { name: "ERC-20", tx: erc20 },
      { name: "custom calldata", tx: custom },
    ])("matches preview, JSON and unsigned bytes on chain " + chainId + " for $name", ({ tx }) => {
      const { json, hex, maxGasCost } = prepareSigningFile(tx, chainId, fees);
      const preview = JSON.parse(serializeTransaction(tx, chainId));
      expect(preview.chainId).toBe("0x" + chainId.toString(16));
      expect(JSON.parse(json)).toEqual({
        ...preview,
        type: "0x2",
        nonce: "0x2a",
        gas: "0x186a0",
        maxFeePerGas: "0x3b9aca01",
        maxPriorityFeePerGas: "0x1",
        accessList: [],
      });
      expect(maxGasCost).toBe(100_000_000_100_000n);
      expect(hex.startsWith("0x02")).toBe(true);
      // Nine RLP fields exclude the three signature components.
      expect(fromRlp(slice(hex, 1))).toHaveLength(9);
      const parsed = parseTransaction(hex);
      expect(parsed).toMatchObject({
        type: "eip1559",
        chainId,
        to: tx.to,
        nonce: 42,
        gas: 100_000n,
        maxFeePerGas: 1_000_000_001n,
        maxPriorityFeePerGas: 1n,
      });
      // viem omits the empty bytes and zero value when parsing their empty RLP strings.
      expect(parsed.value ?? 0n).toBe(tx.value);
      expect(parsed.data ?? "0x").toBe(tx.data);
      expect(parsed.accessList ?? []).toEqual([]);
      for (const key of ["r", "s", "v", "yParity", "from"]) expect(parsed).not.toHaveProperty(key);
    });
  }

  it("writes canonical zero quantities and the exact unsigned one-wei payload", () => {
    const { json, hex } = prepareSigningFile(eth, 1, {
      nonce: "0",
      gasLimit: "21000",
      maxFeeGwei: "0.000000001",
      priorityFeeGwei: "0",
    });
    expect(JSON.parse(json)).toMatchObject({ nonce: "0x0", maxPriorityFeePerGas: "0x0" });
    expect(hex).toBe("0x02df0180800182520894" + "11".repeat(20) + "0180c0");
  });

  it("accepts the largest exact nonce, gas cap and equal priority and max fees", () => {
    const { hex } = prepareSigningFile(eth, 1, {
      ...fees,
      nonce: String(Number.MAX_SAFE_INTEGER),
      gasLimit: "16777216",
      priorityFeeGwei: fees.maxFeeGwei,
    });
    expect(parseTransaction(hex)).toMatchObject({
      nonce: Number.MAX_SAFE_INTEGER,
      gas: 16_777_216n,
      maxPriorityFeePerGas: 1_000_000_001n,
    });
  });

  it("rejects unknown chains at runtime and ignores extra fields on drafts", () => {
    for (const invalid of [0, 56, 137, "1", "10", null]) {
      const chainId = invalid as DraftChainId;
      expect(() => serializeTransaction(eth, chainId)).toThrow(/chain/);
      expect(() => prepareSigningFile(eth, chainId, fees)).toThrow(/chain/);
    }
    const extra = { ...eth, chainId: 11155111, from: recipient, nonce: 999, type: "legacy" };
    expect(prepareSigningFile(extra, 1, fees)).toEqual(prepareSigningFile(eth, 1, fees));
    expect(() => prepareSigningFile({ ...eth, to: zeroAddress }, 1, fees)).toThrow(/address/);
    expect(() => prepareSigningFile({ ...eth, data: "0x1" }, 1, fees)).toThrow(/hex/);
    expect(() => prepareSigningFile({ ...eth, value: -1n }, 1, fees)).toThrow(/uint256/);
  });

  it("checks the gas floor for empty data, ERC-20 and mixed zero and nonzero bytes", () => {
    const prepare = (gasLimit: string) => prepareSigningFile(custom, 1, { ...fees, gasLimit });
    expect(() => prepareSigningFile(eth, 1, { ...fees, gasLimit: "20999" })).toThrow(/21000/);
    expect(() => prepareSigningFile(erc20, 1, { ...fees, gasLimit: "21000" })).toThrow(/Gas limit/);
    expect(() => prepare("21089")).toThrow(/21090/);
    expect(parseTransaction(prepare("21090").hex).gas).toBe(21_090n);
  });

  it("requires explicit decimal inputs without rounding, signs or exponent notation", () => {
    for (const field of Object.keys(fees)) {
      for (const input of ["", " ", "-1", "+1", "0x10", "1e3", "1.0000000001", "1,000", "NaN", 1]) {
        expect(() => prepareSigningFile(eth, 1, { ...fees, [field]: input })).toThrow();
      }
    }
    for (const invalid of [
      { nonce: "1.5" },
      { nonce: "9007199254740992" },
      { gasLimit: "21000.1" },
      { gasLimit: "16777217" },
      { maxFeeGwei: "0", priorityFeeGwei: "0" },
      { priorityFeeGwei: "1.000000002" },
      { maxFeeGwei: String(maxUint256) },
    ]) {
      expect(() => prepareSigningFile(eth, 1, { ...fees, ...invalid })).toThrow();
    }
  });

  it("bounds value plus the worst-case gas charge in wei", () => {
    const value = maxUint256 - 100_000_000_100_000n;
    expect(() => prepareSigningFile({ ...eth, value }, 1, fees)).not.toThrow();
    expect(() => prepareSigningFile({ ...eth, value: value + 1n }, 1, fees)).toThrow(/uint256/);
    expect(() => prepareSigningFile(eth, 1, { ...fees, maxFeeGwei: "1" + "0".repeat(67) })).toThrow(
      /uint256/,
    );
  });
});
