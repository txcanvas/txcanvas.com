import { isSupportedChainId } from "./chains";
import { formatGwei, fromRlp, isHex, slice, type Hex } from "viem";
import {
  parseAddress,
  prepareSigningFile,
  type DraftChainId,
  type FeeInput,
  type Transaction,
} from "./transaction";

export const MAX_SIGNING_FILE_BYTES = 4 * 1024 * 1024;

export type InspectedFile = {
  format: "json" | "hex";
  chainId: DraftChainId;
  tx: Transaction;
  fees: FeeInput;
  json: string;
  hex: Hex;
  maxGasCost: bigint;
};

const fields = [
  "type",
  "chainId",
  "nonce",
  "gas",
  "maxFeePerGas",
  "maxPriorityFeePerGas",
  "to",
  "value",
  "data",
  "accessList",
] as const;
type Envelope = Record<(typeof fields)[number], unknown>;

class FileError extends Error {}

function jsonEnvelope(text: string): Envelope {
  // This format has ten fields, no nested objects and only one array, which must be empty.
  // Bound the structure before parsing and count separators before JSON.parse drops duplicate keys.
  if (
    text.includes("\\") ||
    text.indexOf("{", 1) !== -1 ||
    text.indexOf("[") !== text.lastIndexOf("[") ||
    text.split(",", fields.length + 1).length !== fields.length
  ) {
    throw new FileError("Use the ten unsigned JSON fields without duplicates, escapes or extra entries.");
  }
  const obj: unknown = JSON.parse(text);
  if (
    typeof obj !== "object" ||
    obj === null ||
    Object.keys(obj).length !== fields.length ||
    !fields.every((key) => Object.hasOwn(obj, key))
  ) {
    throw new FileError("Expected the complete unsigned TxCanvas JSON without extra fields.");
  }
  return obj as Envelope;
}

function hexEnvelope(text: string): Envelope {
  if (!text.startsWith("0x02") || !isHex(text, { even: true })) {
    throw new FileError("Enter unsigned type 2 JSON or complete HEX bytes starting with 0x02.");
  }
  // Inspect viem's RLP fields before numeric conversion. An unsigned type 2 list has exactly nine.
  const list = fromRlp(slice(text, 1));
  if (!Array.isArray(list) || list.length !== 9) {
    throw new FileError("Expected an unsigned EIP-1559 transaction with exactly nine fields.");
  }
  const [chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gas, to, value, data, accessList] = list;
  return {
    type: "0x2",
    chainId,
    nonce,
    gas,
    maxFeePerGas,
    maxPriorityFeePerGas,
    to,
    value,
    data,
    accessList,
  };
}

function quantity(value: unknown, format: InspectedFile["format"]) {
  if (typeof value !== "string" || value.length > 66 || !isHex(value)) {
    throw new FileError("All quantities must be unsigned hexadecimal integers up to 256 bits.");
  }
  if (format === "hex") {
    if (value === "0x") return 0n;
    if (value.startsWith("0x00")) throw new FileError("RLP integers must not contain leading zero bytes.");
  } else if (!/^0x(0|[1-9a-f][0-9a-f]*)$/.test(value)) {
    throw new FileError("Use lowercase JSON hex quantities without leading zeros.");
  }
  return BigInt(value);
}

export function inspectSigningFile(source: string): InspectedFile {
  if (typeof source !== "string") throw new FileError("Expected a text file.");
  if (
    source.length > MAX_SIGNING_FILE_BYTES ||
    new TextEncoder().encode(source).length > MAX_SIGNING_FILE_BYTES
  ) {
    throw new FileError("The unsigned file must be 4 MiB or smaller.");
  }
  const text = source.trim();
  const format = text.startsWith("{") ? "json" : "hex";
  try {
    const input = format === "json" ? jsonEnvelope(text) : hexEnvelope(text);
    if (input.type !== "0x2" || !Array.isArray(input.accessList) || input.accessList.length !== 0) {
      throw new FileError("Only unsigned type 2 transactions with an empty access list are supported.");
    }
    const chainId = Number(quantity(input.chainId, format));
    if (!isSupportedChainId(chainId)) {
      throw new FileError("The file must target a supported network.");
    }
    if (typeof input.to !== "string" || input.to.length !== 42 || !isHex(input.data, { even: true })) {
      throw new FileError("Expected a destination address and complete calldata bytes.");
    }
    const tx = {
      to: parseAddress(input.to),
      value: quantity(input.value, format),
      data: input.data,
    };
    const fees = {
      nonce: String(quantity(input.nonce, format)),
      gasLimit: String(quantity(input.gas, format)),
      maxFeeGwei: formatGwei(quantity(input.maxFeePerGas, format)),
      priorityFeeGwei: formatGwei(quantity(input.maxPriorityFeePerGas, format)),
    };
    const file = prepareSigningFile(tx, chainId, fees);
    if (format === "hex" && file.hex.toLowerCase() !== text.toLowerCase()) {
      throw new FileError("The HEX file does not match the canonical unsigned encoding.");
    }
    return { format, chainId, tx, fees, ...file };
  } catch (error) {
    // Native JSON and viem exceptions can quote sensitive file contents.
    if (error instanceof FileError) throw error;
    throw new FileError("Invalid unsigned EIP-1559 file. Check the encoding, address, nonce and fees.");
  }
}
