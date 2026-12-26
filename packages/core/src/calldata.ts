import {
  decodeFunctionData,
  encodeFunctionData,
  erc20Abi,
  isAddress,
  parseAbiItem,
  toFunctionSelector,
  toFunctionSignature,
  type AbiFunction,
  type AbiParameter,
  type Hex,
} from "viem";
import { parseHex } from "./hex";

// A recognized selector is only a candidate interpretation. Keep the raw bytes
// and require an exact round trip in decodeCall before exposing any arguments.
export const protocolParameters: Readonly<Record<string, readonly string[]>> = {
  "execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)": [
    "Target",
    "Value (wei)",
    "Payload",
    "Operation",
    "Safe gas",
    "Base gas",
    "Gas price",
    "Gas token",
    "Refund receiver",
    "Signatures",
  ],
  "bridgeETHTo(address,uint32,bytes)": ["Recipient", "Destination gas limit", "Extra data"],
  "deposit()": [],
  "withdraw(uint256)": ["Amount (wei)"],
  "bridgeERC20To(address,address,address,uint256,uint32,bytes)": [
    "Local token",
    "Remote token",
    "Recipient",
    "Base units",
    "Destination gas limit",
    "Extra data",
  ],
  "proveWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes),uint256,(bytes32,bytes32,bytes32,bytes32),bytes[])":
    ["Withdrawal", "Game or output index", "Output root proof", "Withdrawal proof"],
  "finalizeWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes))": ["Withdrawal"],
  "finalizeWithdrawalTransactionExternalProof((uint256,address,address,uint256,uint256,bytes),address)": [
    "Withdrawal",
    "Proof submitter",
  ],
  "executeTransaction(bytes32[],uint256,address,address,uint256,uint256,uint256,uint256,bytes)": [
    "Outbox proof",
    "Position",
    "L2 sender",
    "L1 recipient",
    "L2 block",
    "L1 block",
    "L2 timestamp",
    "Value (wei)",
    "Data",
  ],
  "outboundTransfer(address,address,uint256,uint256,uint256,bytes)": [
    "L1 token",
    "L2 recipient",
    "Base units",
    "L2 gas limit",
    "Max fee per gas (wei)",
    "Retryable data",
  ],
  "outboundTransfer(address,address,uint256,bytes)": ["L1 token", "L1 recipient", "Base units", "Extra data"],
  "multicall(uint256,bytes[])": ["Deadline", "Calls"],
  "exactInputSingle((address,address,uint24,address,uint256,uint256,uint160))": ["V3 swap parameters"],
  "quoteExactInputSingle((address,address,uint256,uint24,uint160))": ["V3 quote parameters"],
  "swapExactETHForTokens(uint256,(address,address,bool)[],address,uint256)": [
    "Min. output",
    "Routes (from, to, stable)",
    "Recipient",
    "Deadline",
  ],
  "swapExactTokensForETH(uint256,uint256,(address,address,bool)[],address,uint256)": [
    "Input",
    "Min. output",
    "Routes (from, to, stable)",
    "Recipient",
    "Deadline",
  ],
  "swapExactTokensForTokens(uint256,uint256,(address,address,bool)[],address,uint256)": [
    "Input",
    "Min. output",
    "Routes (from, to, stable)",
    "Recipient",
    "Deadline",
  ],
  "depositForBurn(uint256,uint32,bytes32,address,bytes32,uint256,uint32)": [
    "Burn units",
    "Destination domain",
    "Mint recipient",
    "Burn token",
    "Destination caller",
    "Max fee units",
    "Minimum finality",
  ],
  "lzReceive((uint32,bytes32,uint64),address,bytes32,bytes,bytes)": [
    "Source EID, sender and nonce",
    "Receiving contract",
    "Message GUID",
    "Verified payload",
    "Extra data",
  ],
  "retryReceiveToken(bytes32,uint8,uint32,address,uint256,bytes)": [
    "Message GUID",
    "Taxi index",
    "Source EID",
    "Original recipient",
    "Amount (wei)",
    "Compose data",
  ],
  "sendToken((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address)": [
    "Stargate send parameters",
    "Messaging fees",
    "Refund address",
  ],
  "send((uint32,bytes32,uint256,uint256,bytes,bytes,bytes),(uint256,uint256),address)": [
    "OFT send parameters",
    "Messaging fees",
    "Refund address",
  ],
  "receiveMessage(bytes,bytes)": ["Message", "Attestation"],
  "depositEth()": [],
  "depositEth(uint256)": ["Legacy parameter (ignored)"],
  "withdrawEth(address)": ["L1 recipient"],
  "swapExactTokensForTokens(uint256,uint256,address[],address,uint256)": [
    "Input",
    "Min. output",
    "Path",
    "Recipient",
    "Deadline",
  ],
  "swapExactETHForTokens(uint256,address[],address,uint256)": [
    "Min. output",
    "Path",
    "Recipient",
    "Deadline",
  ],
  "swapExactTokensForETH(uint256,uint256,address[],address,uint256)": [
    "Input",
    "Min. output",
    "Path",
    "Recipient",
    "Deadline",
  ],
  "castVote(uint256,uint8)": ["Proposal ID", "Support"],
  "castVoteWithReason(uint256,uint8,string)": ["Proposal ID", "Support", "Reason"],
  "propose(address[],uint256[],bytes[],string)": ["Targets", "Values (wei)", "Calldatas", "Description"],
  "schedule(address,uint256,bytes,bytes32,bytes32,uint256)": [
    "Target",
    "Value (wei)",
    "Payload",
    "Predecessor",
    "Salt",
    "Delay (s)",
  ],
  "execute(address,uint256,bytes,bytes32,bytes32)": [
    "Target",
    "Value (wei)",
    "Payload",
    "Predecessor",
    "Salt",
  ],
};
const protocols = new Map(Object.keys(protocolParameters).map((s) => [toFunctionSelector(s), s]));

export function parseFunction(signature: string): AbiFunction {
  const source = signature.trim().replace(/;$/, "").replace(/\s+/g, " ");
  try {
    const item = parseAbiItem(source.startsWith("function ") ? source : "function " + source);
    if (item.type === "function") return item;
  } catch {
    // Surface actionable guidance instead of the ABI parser's internal diagnostics.
  }
  throw new Error("Enter a function signature such as transfer(address,uint256).");
}

// Validate JSON types before viem can coerce a missing or malformed value to zero.
function argument(input: AbiParameter, value: unknown): unknown {
  const type = input.type;
  const elementType = type.replace(/\[\d*\]$/, "");
  if (elementType !== type) {
    if (!Array.isArray(value)) throw new Error("Expected an array for " + type + ".");
    const element = { ...input, type: elementType } as AbiParameter;
    return value.map((item) => argument(element, item));
  }
  if (type === "tuple" && "components" in input) {
    if (Array.isArray(value)) return argumentsFor(input.components, value);
    if (typeof value === "object" && value !== null) {
      return input.components.map((part) => {
        if (!part.name || !Object.hasOwn(value, part.name)) {
          throw new Error("Supply all tuple components in order as an array.");
        }
        return argument(part, (value as Record<string, unknown>)[part.name]);
      });
    }
  }
  if (/^u?int\d*$/.test(type)) {
    if (typeof value === "number" && !Number.isSafeInteger(value)) {
      throw new Error("Use a quoted decimal string for large integers.");
    }
    if (typeof value === "number" || (typeof value === "string" && /^-?\d+$/.test(value))) {
      return BigInt(value);
    }
  }
  if (type === "bool" && typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (type === "string") return value;
    if (type === "address" && isAddress(value, { strict: true })) return value;
    if (type.startsWith("bytes")) return parseHex(value);
  }
  throw new Error("Expected an ABI argument of type " + type + ".");
}

function argumentsFor(inputs: readonly AbiParameter[], values: unknown): unknown[] {
  if (!Array.isArray(values) || inputs.length !== values.length) {
    throw new Error("Expected a JSON array with " + inputs.length + " arguments.");
  }
  return inputs.map((input, index) => argument(input, values[index]));
}

export function encodeCall(signature: string, argsJson: string): Hex {
  const item = parseFunction(signature);
  let values: unknown;
  try {
    values = JSON.parse(argsJson.trim() || "[]", (_, value: unknown, context?: { source?: string }) => {
      // Check the original token when available, before e.g. 1e-400 becomes zero.
      if (typeof value === "number" && context?.source && !/^-?\d+$/.test(context.source)) {
        throw new Error("Use whole numbers without exponents for ABI arguments.");
      }
      return value;
    });
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error("Enter a valid JSON array of function arguments.");
  }
  const args = argumentsFor(item.inputs, values);
  return encodeFunctionData({ abi: [item], functionName: item.name, args });
}

export function decodeCall(data: string, signature?: string): { signature: string; args: unknown } {
  const hex = parseHex(data).toLowerCase() as Hex;
  if (hex.length < 10) throw new Error("Calldata must include a four-byte selector.");
  const candidate = signature?.trim() || protocols.get(hex.slice(0, 10) as Hex);
  const functions = candidate
    ? [parseFunction(candidate)]
    : erc20Abi.filter((item) => item.type === "function");
  const item = functions.find((fn) => toFunctionSelector(fn) === hex.slice(0, 10));
  if (!item) {
    throw new Error(
      signature?.trim()
        ? "The selector does not match the function signature."
        : "Unknown selector. Enter the function signature to decode this call.",
    );
  }
  const { args = [] } = decodeFunctionData({ abi: [item], data: hex });
  // A valid prefix can hide unparsed bytes. Only present a complete, canonical match.
  if (encodeFunctionData({ abi: [item], functionName: item.name, args }) !== hex) {
    throw new Error("Calldata has extra bytes or a non-canonical encoding.");
  }
  return {
    signature: toFunctionSignature(item),
    args: JSON.parse(JSON.stringify(args, (_, v) => (typeof v === "bigint" ? v.toString() : v))),
  };
}
