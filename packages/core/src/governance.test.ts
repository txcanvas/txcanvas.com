import { decodeAbiParameters, maxUint256, parseAbiParameters, zeroAddress } from "viem";
import { describe, expect, it } from "vitest";
import { buildGovernorProposal, buildGovernorVote, MAX_GOVERNOR_CALLS } from "./governance";

const governor = "0x1111111111111111111111111111111111111111";
const vote = { governor, proposalId: String(maxUint256), choice: "Against" };
const a = {
  to: "0x2222222222222222222222222222222222222222",
  value: "0.000000000000000001",
  data: "0x",
};
const b = {
  to: "0x3333333333333333333333333333333333333333",
  value: "0.000000000000000002",
  data: "0x1234",
};
const proposal = { governor, description: "0xabcd", calls: [a, b] };
const id = "0xff35dfc3b26b042af05a6d00d8d9e02ff5ee324e99a019dbbd5a7763d6a32264";

describe("OpenZeppelin Governor", () => {
  it.each([
    ["Against", 0],
    ["For", 1],
    ["Abstain", 2],
  ] as const)("encodes %s without a reason", (choice, support) => {
    const draft = buildGovernorVote({ ...vote, choice });
    expect(draft.proposalId).toBe(maxUint256);
    expect(draft.tx).toEqual({
      to: governor,
      value: 0n,
      data: "0x56781388" + "f".repeat(64) + "0".repeat(63) + support,
    });
  });

  it("preserves public reasons and padded hex IDs", () => {
    const reason = "Budget Δ\nSecond line ";
    const { tx, idHex } = buildGovernorVote({ ...vote, proposalId: "0x002a", reason });
    expect(idHex).toBe("0x" + "0".repeat(62) + "2a");
    expect(tx.data.slice(0, 10)).toBe("0x7b3c71d3");
    expect(
      decodeAbiParameters(
        parseAbiParameters("uint256, uint8, string"),
        ("0x" + tx.data.slice(10)) as `0x${string}`,
      ),
    ).toEqual([42n, 0, reason]);
  });

  it("checks the exact ID of ordered calls and a UTF-8 description that looks like hex", () => {
    const draft = buildGovernorProposal({ ...proposal, expectedId: String(BigInt(id)) });
    expect(draft.tx.to).toBe(governor);
    expect(draft.tx.value).toBe(0n);
    expect(draft.total).toBe(3n);
    expect(draft.idHex).toBe(id);
    expect(draft.descriptionHash).toBe(
      "0x77b446f7f7431b79d3ee0ee3faafefd90f1f8cc91b5c88cf21bac16ac0c8590b",
    );
    expect(draft.matches).toBe(true);
    expect(draft.tx.data.slice(0, 10)).toBe("0x7d5e81e2");
    expect(
      decodeAbiParameters(
        parseAbiParameters("address[], uint256[], bytes[], string"),
        ("0x" + draft.tx.data.slice(10)) as `0x${string}`,
      ),
    ).toEqual([[a.to, b.to], [1n, 2n], [a.data, b.data], proposal.description]);
    expect(buildGovernorProposal({ ...proposal, governor: b.to, expectedId: id }).matches).toBe(true);
    expect(buildGovernorProposal({ ...proposal, calls: [b, a], expectedId: id }).matches).toBe(false);
    expect(buildGovernorProposal({ ...proposal, description: "0xabcd ", expectedId: id }).matches).toBe(
      false,
    );
  });

  it("rejects invalid IDs, choices, unsafe text and malformed calls", () => {
    for (const proposalId of ["", "1e2", "-1", "0x", "0xGG", String(maxUint256 + 1n)]) {
      expect(() => buildGovernorVote({ ...vote, proposalId })).toThrow(/ID/);
    }
    expect(() => buildGovernorVote({ ...vote, choice: "" })).toThrow(/Choose/);
    expect(() => buildGovernorVote({ ...vote, reason: "x\u202Ey" })).toThrow(/invisible/);
    expect(() => buildGovernorProposal({ ...proposal, governor: zeroAddress })).toThrow(/zero address/);
    expect(() => buildGovernorProposal({ ...proposal, description: " \n " })).toThrow(/visible/);
    expect(() => buildGovernorProposal({ ...proposal, expectedId: "abc" })).toThrow(/ID/);
    for (const calls of [[], Array(MAX_GOVERNOR_CALLS + 1).fill(a)]) {
      expect(() => buildGovernorProposal({ ...proposal, calls })).toThrow(/calls/);
    }
    for (const change of [{ to: zeroAddress }, { value: "0.0000000000000000001" }, { data: "0x1" }]) {
      expect(() => buildGovernorProposal({ ...proposal, calls: [a, { ...b, ...change }] })).toThrow(
        /Call 2/,
      );
    }
    const large = { ...a, data: "0x" + "00".repeat(65537) };
    expect(() => buildGovernorProposal({ ...proposal, calls: [large, large] })).toThrow(/128 KiB/);
  });
});
