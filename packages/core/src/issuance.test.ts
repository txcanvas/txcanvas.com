import { expect, describe, it } from "vitest";
import {
  concatHex,
  getAddress,
  keccak256,
  maxUint256,
  parseTransaction,
  slice,
  zeroAddress,
  type Hex,
} from "viem";
import { buildIssuance, decodeIssuance, issuanceFactory, issuanceFactoryCodeHash } from "./issuance";
import { prepareSigningFile } from "./transaction";

const example = {
  name: "Example Token",
  symbol: "EXT",
  decimals: "6",
  supply: "123.456789",
  recipient: "0x2222222222222222222222222222222222222222",
  salt: "0x" + "01".repeat(32),
};

describe("fixed-supply CREATE2 issuance", () => {
  it("matches the isolated EVM deployment and its independent CREATE2 preimage", () => {
    const issue = buildIssuance(example);
    const { draft, predicted, initCodeHash } = issue;
    expect(draft.value).toBe(0n);
    expect(draft.to.toLowerCase()).toBe("0x4e59b44847b379578588920ca78fbf26c0b4956c");
    expect(issuanceFactoryCodeHash).toBe(
      "0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989",
    );
    expect(slice(draft.data, 0, 32)).toBe(example.salt);
    expect(keccak256(slice(draft.data, 32))).toBe(initCodeHash);
    expect(initCodeHash).toBe("0x32af5bd87194fbad6fc2446b58acb0d6b83f93dd3051eabbde67d01ff7c911db");
    expect(predicted).toBe("0x5AA7da5F2b707f72393a6596f1fEDF5231D18196");
    const preimage = concatHex(["0xff", draft.to, issue.salt, initCodeHash]);
    expect(getAddress(slice(keccak256(preimage), 12))).toBe(predicted);
    expect(issue.baseUnits).toBe(123456789n);
    expect(decodeIssuance(draft)).toEqual(issue);
  });
  it.each([1, 11155111] as const)(
    "keeps the exact factory payload in unsigned JSON and HEX on chain %i",
    (chainId) => {
      const { draft } = buildIssuance(example);
      const file = prepareSigningFile(draft, chainId, {
        nonce: "4",
        gasLimit: "2000000",
        maxFeeGwei: "10",
        priorityFeeGwei: "1",
      });
      expect(JSON.parse(file.json)).toMatchObject({
        chainId: "0x" + chainId.toString(16),
        to: draft.to,
        value: "0x0",
        data: draft.data,
      });
      const tx = parseTransaction(file.hex);
      expect(tx).toMatchObject({ chainId, data: draft.data, type: "eip1559" });
      expect(tx.to?.toLowerCase()).toBe(draft.to.toLowerCase());
      expect(tx.value ?? 0n).toBe(0n);
      expect(tx.r).toBeUndefined();
    },
  );
  it("scales without rounding and handles long names, 18 decimals and uint256 boundaries", () => {
    const issue = buildIssuance({
      ...example,
      name: "A".repeat(64),
      decimals: "18",
      supply: "0.000000000000000001",
    });
    expect(issue.baseUnits).toBe(1n);
    expect(decodeIssuance(issue.draft)).toEqual(issue);
    expect(buildIssuance({ ...example, decimals: "0", supply: maxUint256.toString() }).baseUnits).toBe(
      maxUint256,
    );
  });
  it("binds every argument and salt to the prediction", () => {
    const { predicted } = buildIssuance(example);
    for (const change of [
      { name: "Replacement" },
      { symbol: "OTHER" },
      { decimals: "9" },
      { supply: "1" },
      { recipient: "0x" + "33".repeat(20) },
      { salt: "0x" + "ff".repeat(32) },
    ]) {
      expect(buildIssuance({ ...example, ...change }).predicted).not.toBe(predicted);
    }
  });
  it.each([
    { name: " Foo" },
    { name: "Foo " },
    { name: "x\u202Ey" },
    { name: "x".repeat(65) },
    { symbol: "" },
    { symbol: "bad symbol" },
    { symbol: "X".repeat(13) },
    { recipient: zeroAddress },
    { recipient: issuanceFactory },
    { recipient: "0x12" },
    { decimals: "19" },
    { decimals: "-1" },
    { decimals: "1.5" },
    { supply: "0" },
    { supply: "1e5" },
    { supply: "0.0000001" },
    { supply: (maxUint256 + 1n).toString(), decimals: "0" },
    { salt: "0x12" },
    { salt: "0x" + "gg".repeat(32) },
    { salt: "0x" + "00".repeat(33) },
  ])("rejects invalid fields %j", (input) => {
    expect(() => buildIssuance({ ...example, ...input })).toThrow();
  });
  it("never labels other proxy calls or noncanonical encodings as the template", () => {
    const { draft } = buildIssuance(example);
    const bytecodeEdit = concatHex([slice(draft.data, 0, 32), "0xff", slice(draft.data, 33)]);
    const invalidPadding = (draft.data.slice(0, -2) + "01") as Hex;
    const badOffset = (draft.data.slice(0, -288 * 2) + "ff".repeat(32) + draft.data.slice(-256 * 2)) as Hex;
    expect(decodeIssuance({ ...draft, value: 1n })).toBeUndefined();
    expect(decodeIssuance({ ...draft, to: zeroAddress })).toBeUndefined();
    for (const data of [
      bytecodeEdit,
      invalidPadding,
      badOffset,
      slice(draft.data, 0, 31),
      concatHex([draft.data, "0x00"]),
    ]) {
      expect(decodeIssuance({ ...draft, data })).toBeUndefined();
    }
  });
});
