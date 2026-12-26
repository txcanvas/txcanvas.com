import {
  concatHex,
  decodeAbiParameters,
  encodeDeployData,
  formatUnits,
  getAddress,
  getContractAddress,
  keccak256,
  maxUint256,
  parseUnits,
  slice,
  type Hex,
} from "viem";
import { issuanceBytecode, issuanceConstructor } from "./issuance-bytecode";
import { issuanceProxy, issuanceProxyRuntime } from "./issuance-proxy";
import { parseAddress, type Transaction } from "./transaction";

export const issuanceFactory = getAddress(issuanceProxy);
export const issuanceFactoryCodeHash = keccak256(issuanceProxyRuntime);

export type IssuanceInput = {
  name: string;
  symbol: string;
  decimals: string;
  recipient: string;
  supply: string;
  salt: string;
};

export function buildIssuance(input: IssuanceInput) {
  const { name, symbol } = input;
  if (name !== name.trim() || !/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/.test(name)) {
    throw new Error(
      "Use 1–64 letters or digits for the name. Spaces, dots, hyphens and underscores are allowed after the first character. Remove trailing spaces.",
    );
  }
  if (!/^[A-Za-z0-9]{1,12}$/.test(symbol))
    throw new Error("Use 1–12 ASCII letters or digits for the symbol.");
  if (!/^(?:[0-9]|1[0-8])$/.test(input.decimals))
    throw new Error("Decimals must be a whole number from 0 to 18.");
  const decimals = Number(input.decimals);
  const amount = input.supply.trim();
  if (!/^\d{1,78}(?:\.\d{1,18})?$/.test(amount) || (amount.split(".")[1]?.length ?? 0) > decimals) {
    throw new Error(
      "Initial supply must be a decimal number with at most " +
        decimals +
        " fractional digits and up to 78 whole digits.",
    );
  }
  const baseUnits = parseUnits(amount, decimals);
  if (baseUnits === 0n || baseUnits > maxUint256)
    throw new Error("Initial supply must fit in a positive uint256 after scaling.");
  const recipient = parseAddress(input.recipient);
  if (recipient === issuanceFactory) throw new Error("The deployment proxy cannot receive the supply.");
  const saltText = input.salt.trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(saltText))
    throw new Error("Salt must be exactly 32 bytes of 0x-prefixed hex.");
  const salt = saltText.toLowerCase() as Hex;

  const initCode = encodeDeployData({
    abi: issuanceConstructor,
    bytecode: issuanceBytecode,
    args: [name, symbol, decimals, recipient, baseUnits],
  });
  const initCodeHash = keccak256(initCode);
  const predicted = getContractAddress({
    opcode: "CREATE2",
    from: issuanceFactory,
    salt,
    bytecodeHash: initCodeHash,
  });
  if (recipient === predicted) throw new Error("The token contract cannot receive its own initial supply.");
  const draft: Transaction = { to: issuanceFactory, value: 0n, data: concatHex([salt, initCode]) };
  return {
    name,
    symbol,
    decimals,
    recipient,
    supply: formatUnits(baseUnits, decimals),
    baseUnits,
    salt,
    initCodeHash,
    predicted,
    draft,
  };
}

// The proxy has no ABI selector. A salt alone must never identify a trusted template.
export function decodeIssuance(tx: Transaction) {
  if (tx.to.toLowerCase() !== issuanceProxy || tx.value !== 0n) return;
  const offset = 32 + (issuanceBytecode.length - 2) / 2;
  // A five-word head followed by two short strings encodes to 288 or 320 bytes.
  const argumentBytes = (tx.data.length - 2) / 2 - offset;
  if (argumentBytes !== 288 && argumentBytes !== 320) return;
  try {
    const data = tx.data.toLowerCase() as Hex;
    if (slice(data, 32, offset) !== issuanceBytecode) return;
    const [name, symbol, decimals, recipient, baseUnits] = decodeAbiParameters(
      issuanceConstructor[0].inputs,
      slice(data, offset),
    );
    if (decimals > 18) return;
    const decoded = buildIssuance({
      name,
      symbol,
      decimals: String(decimals),
      recipient,
      supply: formatUnits(baseUnits, decimals),
      salt: slice(data, 0, 32),
    });
    if (decoded.draft.data === data) return decoded;
  } catch {
    return;
  }
}
