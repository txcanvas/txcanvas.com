import { maxUint256, zeroAddress } from "viem";
import { describe, expect, it } from "vitest";
import { buildTransaction, buildTransfer, parseAddress, serializeTransaction } from "./index";

const recipient = "0x1111111111111111111111111111111111111111";
const token = { address: "0x2222222222222222222222222222222222222222", decimals: 6 };

describe("transaction targets", () => {
  it("normalizes addresses and rejects invalid checksums", () => {
    const checksum = "0x52908400098527886E0F7030069857D2E4169EE7";
    expect(parseAddress(" " + checksum.toLowerCase() + " ")).toBe(checksum);
    expect(() => parseAddress(checksum.replace("E", "e"))).toThrow(/address/);
  });

  it("blocks invalid and zero targets for both transfer types", () => {
    for (const address of [zeroAddress, "", "0x1234", "alice.eth"]) {
      expect(() => buildTransfer({ amount: "1", recipient: address })).toThrow(/address/);
      expect(() => buildTransfer({ amount: "1", recipient: address, token })).toThrow(/address/);
      expect(() => buildTransfer({ amount: "1", recipient, token: { ...token, address } })).toThrow(
        /address/,
      );
      expect(() => buildTransaction({ to: address, value: "1", data: "" })).toThrow(/address/);
    }
  });
});

describe("transfers", () => {
  it("preserves every wei and sends ETH directly", () => {
    const tx = buildTransfer({ recipient, amount: "1.000000000000000001" });
    expect(tx).toEqual({ to: recipient, value: 1_000_000_000_000_000_001n, data: "0x" });
  });

  it("targets the token contract with zero ETH and exact ERC-20 transfer bytes", () => {
    const tx = buildTransfer({ recipient, amount: "1.000001", token });
    expect(tx).toEqual({
      to: token.address,
      value: 0n,
      data: "0xa9059cbb" + recipient.slice(2).padStart(64, "0") + "f4241".padStart(64, "0"),
    });
  });

  it("rejects zero, ambiguous notation, and values requiring rounding", () => {
    for (const amount of ["", "0", "0.00", "-1", "+1", "1e9", "1,000", "0xff", "1.0000001", "0.0000009"]) {
      expect(() => buildTransfer({ recipient, amount, token })).toThrow();
    }
    expect(() => buildTransfer({ recipient, amount: "0.0000000000000000009" })).toThrow(/18 decimal/);
  });

  it("checks token precision and the uint256 boundary after scaling", () => {
    const transfer = (decimals: number, amount = "1") =>
      buildTransfer({ recipient, amount, token: { ...token, decimals } });
    for (const decimals of [-1, 0.5, 256, NaN]) {
      expect(() => transfer(decimals)).toThrow(/decimals/);
    }
    expect(transfer(0, String(maxUint256)).data.endsWith("f".repeat(64))).toBe(true);
    expect(() => transfer(0, String(maxUint256 + 1n))).toThrow(/uint256/);
    expect(() => transfer(255)).toThrow(/uint256/);
    expect(() => transfer(0, "0.1")).toThrow(/0 decimal/);
  });
});

describe("unsigned Sepolia requests", () => {
  it("serializes chain and wei as hex quantities without signatures or guessed fees", () => {
    const tx = buildTransaction({ to: recipient, value: "0.000000000000000016", data: "0x1234" });
    expect(JSON.parse(serializeTransaction(tx))).toEqual({
      chainId: "0xaa36a7",
      to: recipient,
      value: "0x10",
      data: "0x1234",
    });
    expect(buildTransaction({ to: recipient, value: "", data: "" })).toEqual({
      to: recipient,
      value: 0n,
      data: "0x",
    });
    expect(() => serializeTransaction({ ...tx, value: -1n })).toThrow(/uint256/);
  });

  it("rejects partial bytes and malformed data", () => {
    for (const data of ["0x1", "abcd", "0Xaa", "0xzz", "0x00 00"]) {
      expect(() => buildTransaction({ to: recipient, value: "0", data })).toThrow(/hex/);
    }
  });
});
