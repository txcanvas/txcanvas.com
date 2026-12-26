import {
  concatHex,
  encodeFunctionData,
  maxUint256,
  parseAbi,
  recoverAddress,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { reviewMessage } from "./messages";
import { validatedSafeCall } from "./safe";
import { parseAddress, type DraftChainId, type Transaction } from "./transaction";

const safeTx = [
  { name: "to", type: "address" },
  { name: "value", type: "uint256" },
  { name: "data", type: "bytes" },
  { name: "operation", type: "uint8" },
  { name: "safeTxGas", type: "uint256" },
  { name: "baseGas", type: "uint256" },
  { name: "gasPrice", type: "uint256" },
  { name: "gasToken", type: "address" },
  { name: "refundReceiver", type: "address" },
  { name: "nonce", type: "uint256" },
];

export const safeAbi = parseAbi([
  "function getThreshold() view returns (uint256)",
  "function getOwners() view returns (address[])",
  "function nonce() view returns (uint256)",
  "function getTransactionHash(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,uint256) view returns (bytes32)",
  "function execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes) payable returns (bool)",
]);

export type SafeInput = { safe: string; nonce: string; chainId: DraftChainId; tx: Transaction };

// Safe 1.3/1.4, CALL only. The outer transaction pays gas. No owner reimbursement.
export function safeProposal({ safe, nonce, chainId, tx }: SafeInput) {
  const address = parseAddress(safe);
  const { to, data, value } = validatedSafeCall(tx, chainId);
  if (!/^(0|[1-9]\d{0,77})$/.test(nonce.trim()) || BigInt(nonce) > maxUint256) {
    throw new Error("Enter the Safe nonce as a non-negative whole number.");
  }
  const args = [to, value, data, 0, 0n, 0n, 0n, zeroAddress, zeroAddress] as const;
  const message = {
    to,
    value: value.toString(),
    data,
    operation: 0,
    safeTxGas: "0",
    baseGas: "0",
    gasPrice: "0",
    gasToken: zeroAddress,
    refundReceiver: zeroAddress,
    nonce: nonce.trim(),
  };
  const payload = JSON.stringify({
    domain: { chainId, verifyingContract: address },
    types: { SafeTx: safeTx },
    primaryType: "SafeTx",
    message,
  });
  const review = reviewMessage("typed", payload, chainId);
  if (review.payload.length > 65536) throw new Error("Use a smaller call for the Safe proposal.");
  return { address, args, nonce: BigInt(nonce), review };
}

export function safeOwners(safe: string, owners: readonly string[], threshold: string) {
  const address = parseAddress(safe);
  if (!owners.length || owners.length > 64) throw new Error("List between 1 and 64 Safe owners.");
  const accounts = owners.map(parseAddress);
  if (new Set(accounts).size !== accounts.length || accounts.some((a) => a === address || BigInt(a) === 1n))
    throw new Error("Use distinct Safe owners. Check the Safe address and owner list.");
  if (!/^[1-9]\d?$/.test(threshold) || Number(threshold) > accounts.length)
    throw new Error("Threshold must be between one and the number of owners.");
  return { accounts, threshold: Number(threshold) };
}

/** Rebuild from the inputs and recover each approval against the same typed digest. */
export async function assembleSafeExecution(
  input: SafeInput,
  owners: string[],
  threshold: string,
  approvals: string[],
) {
  const { args, address, review } = safeProposal(input);
  const config = safeOwners(address, owners, threshold);
  if (!approvals.length || approvals.length > config.threshold)
    throw new Error("Enter at least one approval, up to the required threshold.");
  const signatures = new Map<Address, Hex>();
  for (const raw of approvals) {
    if (!/^0x[0-9a-f]{128}1[bc]$/i.test(raw) || !raw.startsWith("0x"))
      throw new Error("Use 65-byte EIP-712 signatures ending in 1b or 1c.");
    const signature = raw as Hex;
    const owner = await recoverAddress({ hash: review.digest, signature }).catch(() => {
      throw new Error("Invalid EOA signature. Verify the proposal and approvals.");
    });
    if (!config.accounts.includes(owner))
      throw new Error("A signature does not match this proposal and owner list.");
    if (signatures.has(owner)) throw new Error("Duplicate owner approval.");
    signatures.set(owner, signature);
  }
  const signers = [...signatures.keys()].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
  if (signers.length < config.threshold) return { signers, tx: undefined };
  const packed = concatHex(signers.map((a) => signatures.get(a)!));
  const data = encodeFunctionData({ abi: safeAbi, functionName: "execTransaction", args: [...args, packed] });
  return { signers, tx: { to: address, value: 0n, data } };
}
