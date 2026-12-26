import { isHex, type Hex } from "viem";

export function parseHex(value: string): Hex {
  const hex = value.trim();
  if (!isHex(hex, { strict: true, even: true })) {
    throw new Error("Enter 0x-prefixed hex with two digits per byte.");
  }
  return hex;
}
