import { describe, expect, it } from "vitest";
import { importAbi } from "./abi-import";
import { decodeCall, encodeCall, parseFunction } from "./calldata";

const transfer = {
  type: "function",
  name: "transfer",
  stateMutability: "nonpayable",
  inputs: [
    { name: "recipient", type: "address" },
    { name: "amount", type: "uint256" },
  ],
  outputs: [{ name: "", type: "bool" }],
};
const balance = {
  type: "function",
  name: "balanceOf",
  stateMutability: "view",
  inputs: [{ name: "account", type: "address" }],
  outputs: [{ name: "amount", type: "uint256" }],
};

describe("JSON ABI import", () => {
  it("reads standard ABI items and ignores unrelated artifact data", () => {
    const abi = [{ type: "event", name: "Transfer" }, transfer, { type: "fallback" }];
    const expected = [
      {
        signature: "transfer(address,uint256)",
        selector: "0xa9059cbb",
        declaration: "transfer(address recipient, uint256 amount) nonpayable returns (bool)",
      },
    ];
    expect(importAbi(JSON.stringify(abi))).toEqual(expected);
    expect(importAbi(JSON.stringify({ abi, bytecode: "0x1234" }))).toEqual(expected);
  });

  it("keeps overloads separate, normalizes aliases and rejects conflicting duplicates", () => {
    const overload = { ...balance, inputs: [{ type: "uint" }] };
    const functions = importAbi(JSON.stringify([balance, overload, balance]));
    expect(functions.map((fn) => fn.signature)).toEqual(["balanceOf(address)", "balanceOf(uint256)"]);
    expect(functions[0].selector).not.toBe(functions[1].selector);
    expect(() => importAbi(JSON.stringify([balance, { ...balance, outputs: [] }]))).toThrow(/Conflicting/);
  });

  it("limits reads to view and pure declarations with outputs", () => {
    const abi = [
      transfer,
      balance,
      { ...balance, name: "verify", stateMutability: "pure" },
      { ...balance, name: "nothing", outputs: [] },
      { ...balance, name: "legacy", stateMutability: undefined, constant: true },
    ];
    expect(importAbi(JSON.stringify(abi), true).map((fn) => fn.signature)).toEqual([
      "balanceOf(address)",
      "verify(address)",
      "legacy(address)",
    ]);
    expect(() => importAbi(JSON.stringify([transfer]), true)).toThrow(/view or pure/);
  });

  it("preserves nested tuple arrays and names through encoding and decoding", () => {
    const info = {
      type: "tuple",
      name: "info",
      components: [
        { name: "count", type: "uint256" },
        { name: "ok", type: "bool" },
      ],
    };
    const inputs = [{ name: "items", type: "tuple[]", components: [info, { type: "bytes", name: "tag" }] }];
    const abi = [{ ...balance, name: "check", inputs, outputs: [info] }];
    const [fn] = importAbi(JSON.stringify(abi));
    expect(fn.signature).toBe("check(((uint256,bool),bytes)[])");
    expect(parseFunction(fn.declaration).outputs).toEqual([info]);
    const args = [[{ info: { count: "9007199254740993", ok: true }, tag: "0x1234" }]];
    const data = encodeCall(fn.declaration, JSON.stringify(args));
    expect(data.startsWith(fn.selector)).toBe(true);
    expect(decodeCall(data, fn.declaration)).toEqual({ signature: fn.signature, args });
  });

  it.each(["", "[", "null", "[]", "{}", '{"abi":{}}', "[null]", '[{"type":"event"}]'])(
    "rejects malformed or function-free input %s",
    (input) => expect(() => importAbi(input)).toThrow(),
  );

  it.each([
    { name: "fake() view returns (uint256) function injected" },
    { stateMutability: "view returns (uint256)" },
    { inputs: [{ type: "tuple[1]" }] },
    { inputs: [{ type: "uint7" }] },
    { inputs: [{ type: "uint256,address" }] },
    { inputs: [{ type: "bool", name: "__proto__" }] },
    { outputs: [{ type: "uint256", name: "a, string b" }] },
    { outputs: null },
  ])("reports the invalid item without silently importing a partial list", (fields) => {
    expect(() => importAbi(JSON.stringify([balance, { ...transfer, ...fields }]))).toThrow(/ABI item 2/);
  });
});
