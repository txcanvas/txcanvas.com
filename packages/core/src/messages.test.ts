import { hashMessage, hashTypedData, stringToHex, zeroAddress } from "viem";
import { describe, expect, it } from "vitest";
import { reviewMessage, verifyMessageSignature } from "./messages";

const chainId = 11155111;
const text = "TxCanvas example";
const data = {
  domain: { name: "TxCanvas example", version: "1", chainId },
  primaryType: "Note",
  types: {
    Note: [
      { name: "text", type: "string" },
      { name: "id", type: "uint256" },
    ],
  },
  message: { text: "Local review", id: "9007199254740993" },
} as const;
// Synthetic r = s = 1 fixture with v = 27. There is no signing key.
const signature = "0x" + "01".padStart(64, "0").repeat(2) + "1b";
const textSigner = "0x08bF65667B7251147558018D559Fe1bf5C095F58";
const typedSigner = "0xA1858726f568dF99A9B9a2F875590ef9D412af37";

function typed(input: unknown) {
  return reviewMessage("typed", JSON.stringify(input), chainId);
}

describe("message review and local EOA checks", () => {
  it("binds the exact UTF-8 text and whitespace to the personal-sign payload", () => {
    const input = " 你好\nWorld 🌏 ";
    expect(reviewMessage("text", input, chainId)).toMatchObject({
      digest: hashMessage(input),
      text: input,
      payload: stringToHex(input),
    });
    expect(reviewMessage("text", input, 1).digest).toBe(hashMessage(input));
    expect(hashMessage(input.trim())).not.toBe(hashMessage(input));
  });

  it("verifies both formats only against the expected account and digest", async () => {
    const personal = reviewMessage("text", text, chainId);
    const structured = typed(data);
    expect(personal.digest).toBe("0xd191c2b4dffd420e9d44fc363c18988af92b1cfd65527baf37f1460667b94933");
    expect(structured.digest).toBe("0x403d4b8c02f891460a4be0698b464012e4d18873c0dbf7e30dea4e12bfdd454b");
    await expect(verifyMessageSignature(personal, signature, textSigner)).resolves.toEqual({
      matches: true,
      signer: textSigner,
    });
    await expect(verifyMessageSignature(structured, signature, typedSigner)).resolves.toEqual({
      matches: true,
      signer: typedSigner,
    });
    await expect(verifyMessageSignature(structured, signature, textSigner)).resolves.toMatchObject({
      matches: false,
    });
    await expect(verifyMessageSignature(personal, "0x01", textSigner)).rejects.toThrow(/65-byte/);
    await expect(verifyMessageSignature(personal, signature, zeroAddress)).rejects.toThrow(/zero/);
    await expect(verifyMessageSignature(personal, "0x" + "00".repeat(65), textSigner)).rejects.toThrow(
      /signature/,
    );
  });

  it("checks nested structs, arrays, domain and integer precision before hashing", () => {
    const nested = {
      ...data,
      types: { ...data.types, Group: [{ name: "items", type: "Note[1]" }] },
      primaryType: "Group",
      message: { items: [data.message] },
    } as const;
    const review = typed(nested);
    expect(review.digest).toBe(
      hashTypedData({ ...nested, message: { items: [{ ...data.message, id: 9007199254740993n }] } }),
    );
    const payload = JSON.parse(review.payload);
    expect(payload.message.items[0].id).toBe("9007199254740993");
    expect(payload.types.EIP712Domain).toContainEqual({ name: "chainId", type: "uint256" });
    expect(typed(payload).digest).toBe(review.digest);
    expect(() => typed({ ...nested, message: { items: [] } })).toThrow(/Array/);
    expect(() =>
      typed({ ...nested, message: { items: [{ ...data.message, extra: "hidden" }] } }),
    ).toThrow(/extra/);
  });

  it("rejects duplicate, escaped duplicate and rounded fields before review", () => {
    const source = JSON.stringify(data);
    for (const raw of [
      source.replace('"message":', '"message":{},"message":'),
      source.replace('"id":"', '"\\u0069d":"1","id":"'),
      source.replace('"9007199254740993"', "9007199254740993"),
      source.replace('"9007199254740993"', "9007199254740992"),
      source.replace('"9007199254740993"', "1e-400"),
    ])
      expect(() => reviewMessage("typed", raw, chainId)).toThrow();
  });

  it("rejects invisible text, raw hexadecimal messages and excessive input", () => {
    for (const value of [
      "",
      "\n",
      "0x1234",
      "a".repeat(64),
      "hidden\u200btext",
      "\u202eABC",
      "\ud800",
      "a".repeat(65537),
    ]) {
      expect(() => reviewMessage("text", value, chainId)).toThrow();
    }
    expect(() => typed({ ...data, message: { ...data.message, text: "abc\u2066def" } })).toThrow(
      /invisible/,
    );
  });

  it("requires the selected chain and matching domain declaration", () => {
    for (const domain of [{}, { chainId: 1 }, { chainId: "1" }, { chainId, extra: "unchecked" }]) {
      expect(() => typed({ ...data, domain })).toThrow();
    }
    expect(() =>
      typed({ ...data, types: { ...data.types, EIP712Domain: [{ name: "name", type: "string" }] } }),
    ).toThrow(/domain/i);
  });

  it("rejects unsupported, duplicate, unbound or ambiguous fields", () => {
    for (const invalid of [
      { extra: true },
      { primaryType: "Unknown" },
      { primaryType: "EIP712Domain" },
      { types: { ...data.types, Hidden: data.types.Note } },
      { types: { Note: [...data.types.Note, data.types.Note[0]] } },
      { types: { Note: [{ name: "constructor", type: "string" }] } },
      { message: { text: text } },
      { message: { ...data.message, id: "-1" } },
      { message: { ...data.message, id: "2".repeat(78) } },
      { message: { ...data.message, id: null } },
      { message: { ...data.message, id: false } },
    ])
      expect(() => typed({ ...data, ...invalid })).toThrow();
  });
});
