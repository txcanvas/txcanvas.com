import { concatHex, parseTransaction, toRlp, zeroAddress, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { inspectSigningFile, MAX_SIGNING_FILE_BYTES } from "./inspect";
import { buildTransaction, buildTransfer, prepareSigningFile } from "./transaction";

const recipient = "0x1111111111111111111111111111111111111111";
const eth = buildTransfer({ recipient, amount: "0.000000000000000001" });
const fees = { nonce: "0", gasLimit: "21000", maxFeeGwei: "0.000000001", priorityFeeGwei: "0" };
const file = prepareSigningFile(eth, 1, fees);
const json = JSON.parse(file.json);

describe("inspecting an unsigned file locally", () => {
  for (const format of ["json", "hex"] as const) {
    it("recovers zero nonce and priority fee in " + format, () => {
      const imported = inspectSigningFile("\n" + file[format] + "\r\n");
      expect(imported).toEqual({ format, chainId: 1, tx: eth, fees, ...file });
    });

    it("round-trips Sepolia ERC-20 and custom transaction files in " + format, () => {
      const token = { address: "0x2222222222222222222222222222222222222222", decimals: 6 };
      const inputs = {
        nonce: String(Number.MAX_SAFE_INTEGER),
        gasLimit: "100000",
        maxFeeGwei: "30.000000001",
        priorityFeeGwei: "1.2",
      };
      for (const tx of [
        buildTransfer({ recipient, token, amount: "1.000001" }),
        buildTransaction({ to: recipient, value: "5.000000000000000001", data: "0xff0001" }),
      ]) {
        const draft = prepareSigningFile(tx, 11155111, inputs);
        const imported = inspectSigningFile(draft[format]);
        expect(imported).toEqual({ format, chainId: 11155111, tx, fees: inputs, ...draft });
        expect(parseTransaction(imported.hex)).toMatchObject({
          type: "eip1559",
          chainId: 11155111,
          nonce: Number.MAX_SAFE_INTEGER,
          maxFeePerGas: 30_000_000_001n,
          maxPriorityFeePerGas: 1_200_000_000n,
          data: tx.data,
        });
      }
    });
  }

  it("accepts JSON whitespace and field order without changing output", () => {
    const reversed = Object.fromEntries(Object.entries(json).reverse());
    const result = inspectSigningFile(JSON.stringify(reversed, null, "\t"));
    expect(result.json).toBe(file.json);
    expect(result.hex).toBe(file.hex);
  });

  it("rejects missing, extra, duplicate, escaped and signed JSON fields", () => {
    for (const source of [
      JSON.stringify({ ...json, data: undefined }),
      JSON.stringify({ ...json, nonce: undefined, from: recipient }),
      JSON.stringify({ ...json, yParity: "0x0", r: "0x1", s: "0x2" }),
      file.json.replace("{", '{"nonce": "0xff",'),
      file.json.replace("{", '{"\\u006eonce": "0x0",'),
      file.json.replace('"nonce"', '"\\u006eonce"'),
      file.json.replace("{", '{"__proto__": {},'),
      file.json + "{}",
    ]) {
      expect(() => inspectSigningFile(source)).toThrow();
    }
  });

  it("rejects ambiguous quantities, unsupported chains, invalid addresses and impossible fees", () => {
    for (const patch of [
      { type: "0x02" },
      { chainId: "0x89" },
      { chainId: 1 },
      { accessList: [recipient] },
      { nonce: "0x20000000000000" },
      { nonce: "0x" },
      { gas: "0x05208" },
      { gas: "0x5207" },
      { value: "0x1 " },
      { value: "0xA" },
      { value: "0x" + "f".repeat(65) },
      { value: 1 },
      { to: null },
      { to: zeroAddress },
      { to: " " + recipient },
      { data: "0x0" },
      { data: "0x00" },
      { maxFeePerGas: "0x0" },
      { maxPriorityFeePerGas: "0x2" },
    ]) {
      expect(() => inspectSigningFile(JSON.stringify({ ...json, ...patch }))).toThrow();
    }
  });

  it("rejects signed, noncanonical and unsupported RLP payloads", () => {
    const fields: Hex[] = ["0x01", "0x", "0x", "0x01", "0x5208", recipient, "0x01", "0x"];
    const wrap = (list: Parameters<typeof toRlp>[0]) => concatHex(["0x02", toRlp(list)]);
    // Synthetic three-field suffix tests the signed shape without obtaining any signatures.
    for (const source of [
      wrap([...fields, [], "0x", "0x01", "0x02"]),
      wrap([...fields, [[recipient, []]]]),
      wrap([...fields, "0x"]),
      wrap(["0x0001", ...fields.slice(1), []]),
      wrap(["0x89", ...fields.slice(1), []]),
      wrap([fields[0], "0x00", ...fields.slice(2), []]),
      wrap([fields[0], [], ...fields.slice(2), []]),
      file.hex.replace("0x02df01", "0x02e08101"),
      file.hex.replace("0x02", "0x01"),
      file.hex + "00",
      file.hex.slice(0, -1),
      file.hex.slice(0, -2),
      "0x02zz",
      "0x02",
    ]) {
      expect(() => inspectSigningFile(source)).toThrow();
    }
  });

  it("counts UTF-8 bytes before trimming and rejects oversized files", () => {
    expect(MAX_SIGNING_FILE_BYTES).toBe(4 * 1024 * 1024);
    const limit = file.hex.padEnd(MAX_SIGNING_FILE_BYTES);
    expect(inspectSigningFile(limit).hex).toBe(file.hex);
    expect(() => inspectSigningFile(limit + " ")).toThrow(/4 MiB/);
    expect(() => inspectSigningFile(limit.slice(0, -1) + "界")).toThrow(/4 MiB/);
  });

  it("does not echo untrusted file contents in errors", () => {
    const secret = "SYNTHETIC_PRIVATE_TEXT";
    for (const invalid of [file.json.replace('"0x0"', secret), secret, "0x02ff" + secret]) {
      expect(() => inspectSigningFile(invalid)).toThrow();
      expect(() => inspectSigningFile(invalid)).not.toThrow(secret);
    }
  });
});
