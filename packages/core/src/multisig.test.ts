import { describe, expect, it } from "vitest";
import { decodeFunctionData, hashTypedData, recoverAddress, zeroAddress, type Hex } from "viem";
import { safeProposal, assembleSafeExecution, safeAbi, safeOwners, type SafeInput } from "./multisig";

const safe = "0x1111111111111111111111111111111111111111";
const to = "0x2222222222222222222222222222222222222222";
const input: SafeInput = { safe, chainId: 1, nonce: "9", tx: { to, value: 123n, data: "0xabcdef" } };
const sig = (parity: "1b" | "1c") => ("0x" + "1".padStart(64, "0").repeat(2) + parity) as Hex;
const signatures = [sig("1b"), sig("1c")];
async function owners() {
  const hash = safeProposal(input).review.digest;
  return Promise.all(signatures.map((signature) => recoverAddress({ hash, signature })));
}

describe("Safe EIP-712 CALL proposals", () => {
  it("binds the proposal to the chain, Safe, nonce and full inner call", () => {
    const { review } = safeProposal(input);
    const typed = JSON.parse(review.payload);
    expect(typed.domain).toEqual({ chainId: 1, verifyingContract: safe });
    expect(typed.message).toEqual({
      to,
      value: "123",
      data: "0xabcdef",
      operation: 0,
      safeTxGas: "0",
      baseGas: "0",
      gasPrice: "0",
      gasToken: zeroAddress,
      refundReceiver: zeroAddress,
      nonce: "9",
    });
    expect(hashTypedData(typed)).toBe(review.digest);
    expect(safeProposal({ ...input, chainId: 11155111 }).review.digest).not.toBe(review.digest);
    expect(safeProposal({ ...input, safe: to }).review.digest).not.toBe(review.digest);
    expect(safeProposal({ ...input, nonce: "10" }).review.digest).not.toBe(review.digest);
  });

  it("validates nonce, owner uniqueness and threshold", () => {
    for (const nonce of ["", "1.1", "1e9", "-1", String(2n ** 256n)]) {
      expect(() => safeProposal({ ...input, nonce })).toThrow(/nonce/);
    }
    for (const members of [[to, to], [], [safe], [zeroAddress]]) {
      expect(() => safeOwners(safe, members, "1")).toThrow();
    }
    for (const invalid of ["0", "2", "1.0"]) expect(() => safeOwners(safe, [to], invalid)).toThrow();
  });

  it("withholds execution until threshold and sorts approvals by owner address", async () => {
    const members = await owners();
    const partial = await assembleSafeExecution(input, members, "2", [signatures[0]]);
    expect(partial.signers).toEqual([members[0]]);
    expect(partial.tx).toBeUndefined();
    const sorted = [...members].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
    const approvals = sorted.map((a) => signatures[members.indexOf(a)]);
    const ready = await assembleSafeExecution(input, members, "2", [...approvals].reverse());
    expect(ready.signers).toEqual(sorted);
    expect(ready.tx).toMatchObject({ to: safe, value: 0n });
    expect(ready.tx!.data.startsWith("0x6a761202")).toBe(true);
    const decoded = decodeFunctionData({ abi: safeAbi, data: ready.tx!.data });
    expect(decoded.functionName).toBe("execTransaction");
    expect(decoded.args).toEqual([...safeProposal(input).args, approvals[0] + approvals[1].slice(2)]);
  });

  it("rejects duplicates, mismatched nonces and unsupported signature modes", async () => {
    const members = await owners();
    await expect(assembleSafeExecution(input, members, "2", [signatures[0], signatures[0]])).rejects.toThrow(
      /Duplicate/,
    );
    await expect(assembleSafeExecution({ ...input, nonce: "7" }, members, "2", signatures)).rejects.toThrow(
      /does not match/,
    );
    await expect(assembleSafeExecution(input, members, "1", ["0x" + "00".repeat(65)])).rejects.toThrow(
      /EIP-712/,
    );
  });
});
