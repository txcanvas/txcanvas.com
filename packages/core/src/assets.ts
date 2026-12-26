import { maxUint256, toFunctionSelector, zeroAddress } from "viem";
import { decodeCall, encodeCall } from "./calldata";
import { parseHex } from "./hex";
import { parseAddress } from "./transaction";

const methods = {
  erc721: "safeTransferFrom(address,address,uint256)",
  erc721WithData: "safeTransferFrom(address,address,uint256,bytes)",
  erc1155: "safeTransferFrom(address,address,uint256,uint256,bytes)",
  approve: "approve(address,uint256)",
  operator: "setApprovalForAll(address,bool)",
  mint: "mint(address,uint256)",
  burn: "burn(uint256)",
};

type NftTransfer = { owner: string; recipient: string; tokenId: string; data?: string };
export type AssetRequest = { contract: string } & (
  | ({ action: "erc721" } & NftTransfer)
  | ({ action: "erc1155"; amount: string } & NftTransfer)
  | { action: "approve"; spender: string; amount: string }
  | { action: "revoke" | "revokeOperator"; spender: string }
  | { action: "revokeToken"; tokenId: string }
  | { action: "mint"; recipient: string; amount: string }
  | { action: "burn"; amount: string }
);

function units(input: string, label = "Amount", allowZero = false) {
  const digits = typeof input === "string" ? input.trim().replace(/^0+(?=\d)/, "") : "";
  if (!/^\d{1,78}$/.test(digits) || BigInt(digits) > maxUint256) {
    throw new Error(label + " must be a whole number within the uint256 range.");
  }
  if (!allowZero && digits === "0") throw new Error(label + " must be greater than zero.");
  return digits;
}

/** All amounts are raw integer units. The NFT owner is an ABI argument, distinct from a sender. */
export function buildAssetCall(input: AssetRequest) {
  const to = parseAddress(input.contract);
  function call(signature: string, ...args: (string | boolean)[]) {
    const data = encodeCall(signature, JSON.stringify(args));
    return { signature, args, tx: { to, value: 0n, data } };
  }
  switch (input.action) {
    case "erc721":
    case "erc1155": {
      const owner = parseAddress(input.owner);
      const recipient = parseAddress(input.recipient);
      const tokenId = units(input.tokenId, "Token ID", true);
      const data = parseHex(input.data?.trim() || "0x");
      if (input.action === "erc1155") {
        return call(methods.erc1155, owner, recipient, tokenId, units(input.amount, "Quantity"), data);
      }
      return data === "0x"
        ? call(methods.erc721, owner, recipient, tokenId)
        : call(methods.erc721WithData, owner, recipient, tokenId, data);
    }
    case "approve":
      return call(methods.approve, parseAddress(input.spender), units(input.amount));
    case "revoke":
      return call(methods.approve, parseAddress(input.spender), "0");
    case "revokeOperator":
      return call(methods.operator, parseAddress(input.spender), false);
    case "revokeToken":
      return call(methods.approve, zeroAddress, units(input.tokenId, "Token ID", true));
    case "mint":
      return call(methods.mint, parseAddress(input.recipient), units(input.amount));
    case "burn":
      return call(methods.burn, units(input.amount));
    default:
      throw new Error("Unknown asset action.");
  }
}

export function buildApprovalQuery(
  input:
    | {
        kind: "allowance" | "operator";
        contract: string;
        owner: string;
        spender: string;
      }
    | { kind: "token"; contract: string; tokenId: string },
) {
  const to = parseAddress(input.contract);
  if (input.kind === "token") {
    const signature = "getApproved(uint256) view returns (address)";
    return {
      to,
      signature,
      data: encodeCall(signature, JSON.stringify([units(input.tokenId, "Token ID", true)])),
    };
  }
  const args = [parseAddress(input.owner), parseAddress(input.spender)];
  const signature =
    input.kind === "operator"
      ? "isApprovedForAll(address,address) view returns (bool)"
      : "allowance(address,address) view returns (uint256)";
  return { to, signature, data: encodeCall(signature, JSON.stringify(args)) };
}

const selectors = new Map(
  Object.values(methods).map((signature) => [toFunctionSelector(signature).toLowerCase(), signature]),
);

/** Like decodeCall, require the entire payload to match the candidate ABI. */
export function decodeAssetCall(data: string) {
  const signature = selectors.get(data.trim().slice(0, 10).toLowerCase());
  if (!signature) throw new Error("Unknown asset selector.");
  return decodeCall(data, signature);
}
