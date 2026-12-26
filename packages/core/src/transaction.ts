import {
  encodeFunctionData,
  erc20Abi,
  getAddress,
  isAddress,
  maxUint256,
  parseUnits,
  serializeTransaction as serializeUnsigned,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { sepolia } from "viem/chains";
import { isSupportedChainId, type DraftChainId } from "./chains";
import { parseHex } from "./hex";

export type Transaction = { to: Address; value: bigint; data: Hex };
export type { DraftChainId } from "./chains";
export type FeeInput = {
  nonce: string;
  gasLimit: string;
  maxFeeGwei: string;
  priorityFeeGwei: string;
};

export function parseAddress(value: string): Address {
  const address = value.trim();
  if (!isAddress(address, { strict: true })) {
    throw new Error("Enter a valid Ethereum address and check its capitalization.");
  }
  if (address === zeroAddress) throw new Error("The zero address is not allowed.");
  return getAddress(address);
}

function checkValue(value: bigint) {
  if (typeof value !== "bigint" || value < 0n || value > maxUint256) {
    throw new Error("Value is outside the uint256 range.");
  }
  return value;
}

export function amountInUnits(input: string, decimals: number, label = "Amount") {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new Error("Token decimals must be a whole number between 0 and 255.");
  }
  const amount = typeof input === "string" ? input.trim() : "";
  if (!/^\d+(\.\d+)?$/.test(amount)) {
    throw new Error(label + " must be a decimal without signs, separators or exponents.");
  }
  // parseUnits can round extra fractional digits. Reject these before conversion.
  const [whole, fraction = ""] = amount.split(".");
  if (fraction.length > decimals) {
    throw new Error(label + " supports at most " + decimals + " decimal places.");
  }
  if (whole.replace(/^0+/, "").length > 78) throw new Error(label + " exceeds uint256.");
  return checkValue(parseUnits(amount, decimals));
}

export function buildTransfer({
  recipient,
  amount,
  token,
}: {
  recipient: string;
  amount: string;
  token?: { address: string; decimals: number };
}): Transaction {
  const to = parseAddress(recipient);
  const units = amountInUnits(amount, token ? token.decimals : 18);
  if (units === 0n) throw new Error("Transfer amount must be greater than zero.");
  if (!token) return { to, value: units, data: "0x" };
  return {
    to: parseAddress(token.address),
    value: 0n,
    data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, units] }),
  };
}

export function buildTransaction({
  to,
  value,
  data,
}: {
  to: string;
  value: string;
  data: string;
}): Transaction {
  return {
    to: parseAddress(to),
    value: amountInUnits(value.trim() || "0", 18),
    data: parseHex(data.trim() || "0x"),
  };
}

export function validatedDraft(tx: Transaction, chainId: DraftChainId) {
  if (!isSupportedChainId(chainId)) {
    throw new Error("Select a supported draft chain.");
  }
  // Pick fields explicitly. Extra properties must not alter the chain or add signature fields.
  return { chainId, to: parseAddress(tx.to), value: checkValue(tx.value), data: parseHex(tx.data) };
}

function rpcJson(fields: object): string {
  return JSON.stringify(
    fields,
    (_, value: unknown) => (typeof value === "bigint" || typeof value === "number" ? toHex(value) : value),
    2,
  );
}

export function serializeTransaction(tx: Transaction, chainId: DraftChainId = sepolia.id): string {
  return rpcJson(validatedDraft(tx, chainId));
}

function wholeNumber(input: string, label: string, max: bigint) {
  const value = typeof input === "string" ? input.trim().replace(/^0+(?=\d)/, "") : "";
  const number = /^\d+$/.test(value) && value.length <= String(max).length ? BigInt(value) : null;
  if (number === null || number > max) {
    throw new Error(label + " must be a whole number no larger than " + max + ".");
  }
  return number;
}

// EIP-7825 per-transaction cap. EIP-7623 sets a calldata floor, not an execution estimate.
const maxGasLimit = 16_777_216n;

export function calldataFloor(data: Hex) {
  let gas = 21_000n;
  for (let i = 2; i < data.length; i += 2) {
    gas += data.slice(i, i + 2) === "00" ? 10n : 40n;
    if (gas > maxGasLimit) throw new Error("Calldata exceeds the transaction gas limit.");
  }
  return gas;
}

export function prepareSigningFile(
  tx: Transaction,
  chainId: DraftChainId,
  fees: FeeInput,
): { json: string; hex: Hex; maxGasCost: bigint } {
  const draft = validatedDraft(tx, chainId);
  // viem represents the nonce as a JS number. Reject values that cannot round-trip.
  const nonce = Number(wholeNumber(fees.nonce, "Nonce", BigInt(Number.MAX_SAFE_INTEGER)));
  const gas = wholeNumber(fees.gasLimit, "Gas limit", maxGasLimit);
  const minimum = calldataFloor(draft.data);
  if (gas < minimum) throw new Error("Gas limit must be at least " + minimum + " for this data.");
  const maxFeePerGas = amountInUnits(fees.maxFeeGwei, 9, "Max fee");
  const maxPriorityFeePerGas = amountInUnits(fees.priorityFeeGwei, 9, "Priority fee");
  if (maxFeePerGas === 0n) throw new Error("Max fee must be greater than zero.");
  if (maxPriorityFeePerGas > maxFeePerGas) throw new Error("Priority fee cannot exceed max fee.");
  const maxGasCost = gas * maxFeePerGas;
  if (maxGasCost + draft.value > maxUint256) throw new Error("Value plus maximum gas cost exceeds uint256.");

  const fields = {
    chainId: draft.chainId,
    nonce,
    gas,
    maxFeePerGas,
    maxPriorityFeePerGas,
    to: draft.to,
    value: draft.value,
    data: draft.data,
    accessList: [],
  };
  return {
    json: rpcJson({ type: 2, ...fields }),
    hex: serializeUnsigned({ type: "eip1559", ...fields }),
    maxGasCost,
  };
}
