import { maxUint256 } from "viem";
import { describe, expect, it } from "vitest";
import { decodeCall, encodeCall, parseFunction } from "./index";

const recipient = "0x1111111111111111111111111111111111111111";

describe("function calls", () => {
  it("parses a full human-readable signature with output types", () => {
    const signature = "function balanceOf(address owner) view returns (uint256);";
    const abi = parseFunction(signature);
    expect(abi.name).toBe("balanceOf");
    expect(abi.stateMutability).toBe("view");
    expect(abi.outputs[0]?.type).toBe("uint256");
    const args = ["0x52908400098527886E0F7030069857D2E4169EE7"];
    const data = encodeCall(signature, JSON.stringify(args));
    expect(decodeCall(data, signature)).toEqual({ signature: "balanceOf(address)", args });
    expect(() => parseFunction("invalid")).toThrow(/signature/);
  });

  it("automatically identifies common ERC-20 functions and preserves large integers", () => {
    const args = [recipient, String(maxUint256)];
    const data = encodeCall("approve(address spender, uint256 amount)", JSON.stringify(args));
    expect(data.slice(0, 10)).toBe("0x095ea7b3");
    expect(decodeCall(data)).toEqual({ signature: "approve(address,uint256)", args });
    expect(decodeCall("0x18160DDD")).toEqual({ signature: "totalSupply()", args: [] });
  });

  it("round-trips custom signatures and nested JSON arguments", () => {
    const signature = "set((uint256,bool)[],string,bytes)";
    const args = [
      [
        ["42", true],
        ["0", false],
      ],
      "hello",
      "0xabcd",
    ];
    const hex = encodeCall(signature, JSON.stringify(args));
    expect(decodeCall(hex, signature)).toEqual({ signature, args });
    expect(() => decodeCall(hex)).toThrow(/Unknown selector/);
    expect(() => decodeCall(hex, "set(bool)")).toThrow(/selector/);
  });

  it("does not coerce invalid JSON or unsafe integers to ABI values", () => {
    for (const json of ["[", "{}", "[]", "[1,2]", "[false]", "[null]", '[""]', "[-1]", '["1.1"]']) {
      expect(() => encodeCall("set(uint256)", json)).toThrow();
    }
    expect(() => encodeCall("set(uint256)", "[9007199254740993]")).toThrow(/quoted/);
    expect(() => encodeCall("set(uint256)", "[1e-400]")).toThrow();
    expect(() => encodeCall("set(uint8)", "[256]")).toThrow();
    expect(() => encodeCall("set(bool)", '["false"]')).toThrow();
    expect(() => encodeCall("set(bytes)", '["0x1"]')).toThrow(/hex/);
  });

  it("rejects incomplete, padded, and trailing calldata", () => {
    expect(() => decodeCall("0x1234")).toThrow(/selector/);
    expect(() => decodeCall("0xa9059cbb")).toThrow();
    expect(() => decodeCall("0x18160ddd00")).toThrow(/extra bytes/);
    const dirtyAddress = "0x70a08231" + "ff".repeat(12) + recipient.slice(2);
    expect(() => decodeCall(dirtyAddress)).toThrow();
  });
});
