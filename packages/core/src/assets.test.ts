import { decodeFunctionData, erc20Abi, erc721Abi, erc1155Abi, maxUint256, zeroAddress } from "viem";
import { describe, expect, it } from "vitest";
import { buildApprovalQuery, buildAssetCall, decodeAssetCall, type AssetRequest } from "./assets";
import { decodeCall } from "./calldata";

const contract = "0x1111111111111111111111111111111111111111";
const owner = "0x2222222222222222222222222222222222222222";
const recipient = "0x3333333333333333333333333333333333333333";
const nft = { contract, owner, recipient, tokenId: "0" };
const approve = { contract, action: "approve", spender: recipient, amount: "123" } as const;

describe("asset drafts", () => {
  it("uses the three-argument ERC-721 overload for empty receiver data and accepts token zero", () => {
    const { tx } = buildAssetCall({ ...nft, action: "erc721" });
    expect(tx).toEqual({ to: contract, value: 0n, data: expect.stringMatching(/^0x42842e0e/) });
    expect(decodeFunctionData({ abi: erc721Abi, data: tx.data }).args).toEqual([owner, recipient, 0n]);
    expect(decodeAssetCall(tx.data).args).toEqual([owner, recipient, "0"]);
  });

  it("preserves nonempty ERC-721 receiver data and a full-width token ID", () => {
    const { tx } = buildAssetCall({ ...nft, action: "erc721", tokenId: String(maxUint256), data: "0x00ff" });
    expect(tx.data.startsWith("0xb88d4fde")).toBe(true);
    expect(decodeAssetCall(tx.data).args).toEqual([owner, recipient, String(maxUint256), "0x00ff"]);
    expect(() => decodeAssetCall(tx.data + "00")).toThrow();
  });

  it("preserves exact ERC-1155 quantities and encodes empty bytes", () => {
    const amount = "12345678901234567890123";
    const { tx, signature, args } = buildAssetCall({ ...nft, action: "erc1155", amount });
    expect(decodeFunctionData({ abi: erc1155Abi, data: tx.data }).args).toEqual([
      owner,
      recipient,
      0n,
      BigInt(amount),
      "0x",
    ]);
    expect(decodeAssetCall(tx.data)).toEqual({ signature, args });
  });

  it("keeps allowance setting and revocation distinct", () => {
    for (const action of ["approve", "revoke"] as const) {
      const { tx } = buildAssetCall({ ...approve, action });
      expect(decodeFunctionData({ abi: erc20Abi, data: tx.data })).toEqual({
        functionName: "approve",
        args: [recipient, action === "approve" ? 123n : 0n],
      });
    }
    const { tx } = buildAssetCall({ ...approve, action: "revokeOperator" });
    expect(decodeAssetCall(tx.data)).toEqual({
      signature: "setApprovalForAll(address,bool)",
      args: [recipient, false],
    });
  });

  it("builds separate allowance and operator reads for the owner and spender", () => {
    for (const kind of ["allowance", "operator"] as const) {
      const { to, signature, data } = buildApprovalQuery({ contract, owner, spender: recipient, kind });
      expect(to).toBe(contract);
      expect(data.slice(0, 10)).toBe(kind === "allowance" ? "0xdd62ed3e" : "0xe985e9c5");
      expect(decodeCall(data, signature).args).toEqual([owner, recipient]);
    }
    expect(() =>
      buildApprovalQuery({ contract, owner: zeroAddress, spender: recipient, kind: "operator" }),
    ).toThrow();
  });

  it("prepares mint and burn calls in raw units", () => {
    const mint = buildAssetCall({ action: "mint", contract, recipient, amount: "0005" });
    expect(decodeAssetCall(mint.tx.data)).toEqual({
      signature: "mint(address,uint256)",
      args: [recipient, "5"],
    });
    const burn = buildAssetCall({ action: "burn", contract, amount: "25" });
    expect(decodeAssetCall(burn.tx.data)).toEqual({ signature: "burn(uint256)", args: ["25"] });
  });

  it.each(["1.2", "1e10", "0x10", "-1", "0", "", String(maxUint256 + 1n)])(
    "rejects invalid or zero quantities (%s)",
    (amount) => {
      expect(() => buildAssetCall({ ...approve, amount })).toThrow();
      expect(() => buildAssetCall({ ...nft, action: "erc1155", amount })).toThrow();
    },
  );

  it("rejects invalid addresses, token IDs, receiver bytes and unknown methods", () => {
    const invalid: AssetRequest[] = [
      { ...nft, action: "erc721", tokenId: "-1" },
      { ...nft, action: "erc721", owner: zeroAddress },
      { ...nft, action: "erc721", recipient: "0x0" },
      { ...nft, action: "erc1155", amount: "3", data: "0x123" },
      { ...approve, contract: zeroAddress },
      { ...approve, spender: zeroAddress },
    ];
    for (const input of invalid) expect(() => buildAssetCall(input)).toThrow();
    expect(() => decodeAssetCall("0xdeadbeef")).toThrow();
  });
});
