import {
  concatHex,
  fromRlp,
  keccak256,
  recoverTransactionAddress,
  serializeTransaction,
  slice,
  toRlp,
} from "viem";
import { describe, expect, it } from "vitest";
import { supportedChains } from "./chains";
import { inspectSigningFile, MAX_SIGNING_FILE_BYTES } from "./inspect";
import { inspectSignedTransaction } from "./signed";
import { prepareSigningFile } from "./transaction";

const tx = { to: "0x1111111111111111111111111111111111111111", value: 1n, data: "0x" } as const;
const envelope = {
  type: "eip1559",
  chainId: 11155111,
  ...tx,
  gas: 21_000n,
  nonce: 7,
  maxFeePerGas: 30_000_000_000n,
  maxPriorityFeePerGas: 1_000_000_000n,
} as const;
// Fixed placeholder fields exercise decoding and recovery without a signing key or wallet.
const placeholder = { r: "0x01", s: "0x01", yParity: 0 } as const;
const raw = serializeTransaction(envelope, placeholder);

describe("signed type 2 review", () => {
  for (const chainId of supportedChains.map(({ id }) => id)) {
    it("recovers the exact reviewed draft and sender on chain " + chainId, async () => {
      const input = serializeTransaction({ ...envelope, chainId }, placeholder);
      const review = await inspectSignedTransaction("\n" + input + "\r\n");
      const file = prepareSigningFile(tx, chainId, {
        nonce: "7",
        gasLimit: "21000",
        maxFeeGwei: "30",
        priorityFeeGwei: "1",
      });
      expect(review.raw).toBe(input);
      expect(review.hash).toBe(keccak256(input));
      expect(review.from).toBe(await recoverTransactionAddress({ serializedTransaction: input }));
      expect(review.unsigned).toEqual(inspectSigningFile(file.hex));
      expect(review.unsigned.hex).toBe(serializeTransaction({ ...envelope, chainId }));
      expect(() => inspectSigningFile(input)).toThrow();
    });
  }

  it("rejects unsigned, truncated, extra, unsupported and malformed payloads", async () => {
    for (const input of [
      "",
      "unexpected private text",
      "0x",
      "0x02",
      "0x02ff",
      "0x02zz",
      serializeTransaction(envelope),
      raw.slice(0, -1),
      raw.slice(0, -2),
      raw + "00",
      raw.replace(/^0x02/, "0x01"),
      serializeTransaction({ ...envelope, chainId: 137 }, placeholder),
      serializeTransaction(
        { ...envelope, accessList: [{ address: tx.to, storageKeys: [] }] },
        placeholder,
      ),
      serializeTransaction({ ...envelope, gas: 20_999n }, placeholder),
    ]) {
      await expect(inspectSignedTransaction(input)).rejects.toThrow(
        /^Invalid signed EIP-1559 transaction\./,
      );
    }
  });

  it("rejects extra fields and invalid or noncanonical parity before accepting a review", async () => {
    const values = fromRlp(slice(serializeTransaction(envelope), 1));
    if (!Array.isArray(values)) throw new Error("Invalid fixture");
    for (const suffix of [
      ["0x", "0x01"],
      ["0x", "0x01", "0x01", "0x"],
      ["0x02", "0x01", "0x01"],
      ["0x00", "0x01", "0x01"],
    ] as const) {
      const input = concatHex(["0x02", toRlp([...values, ...suffix])]);
      await expect(inspectSignedTransaction(input)).rejects.toThrow(/Invalid signed/);
    }
  });

  it("applies the same UTF-8 limit as unsigned review before trimming", async () => {
    await expect(inspectSignedTransaction(raw.padEnd(MAX_SIGNING_FILE_BYTES + 1))).rejects.toThrow(
      /4 MiB/,
    );
    const padded = raw + "\u3000".repeat(Math.ceil(MAX_SIGNING_FILE_BYTES / 3));
    await expect(inspectSignedTransaction(padded)).rejects.toThrow(/4 MiB/);
  });
});
