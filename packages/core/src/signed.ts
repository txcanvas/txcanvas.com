import {
  concatHex,
  fromRlp,
  isHex,
  keccak256,
  parseTransaction,
  recoverTransactionAddress,
  serializeTransaction,
  slice,
  toRlp,
  type Address,
  type Hex,
} from "viem";
import { inspectSigningFile, MAX_SIGNING_FILE_BYTES, type InspectedFile } from "./inspect";
import { parseAddress } from "./transaction";

export type SignedReview = {
  raw: Hex;
  hash: Hex;
  from: Address;
  unsigned: InspectedFile;
};

/** Only accept canonical signed envelopes corresponding to a supported unsigned draft. */
export async function inspectSignedTransaction(input: string): Promise<SignedReview> {
  if (
    typeof input !== "string" ||
    input.length > MAX_SIGNING_FILE_BYTES ||
    new TextEncoder().encode(input).length > MAX_SIGNING_FILE_BYTES
  )
    throw new Error("Use a signed HEX transaction up to 4 MiB.");
  try {
    const raw = input.trim().toLowerCase();
    if (!isHex(raw, { strict: true, even: true }) || !raw.startsWith("0x02")) throw new Error();
    const fields = fromRlp(slice(raw, 1));
    if (!Array.isArray(fields) || fields.length !== 12 || !["0x", "0x01"].includes(String(fields[9])))
      throw new Error();
    const unsigned = inspectSigningFile(concatHex(["0x02", toRlp(fields.slice(0, 9))]));
    const signed = parseTransaction(raw);
    if (
      signed.type !== "eip1559" ||
      !signed.r ||
      !signed.s ||
      serializeTransaction(signed).toLowerCase() !== raw
    )
      throw new Error();
    const from = parseAddress(
      await recoverTransactionAddress({ serializedTransaction: raw as `0x02${string}` }),
    );
    return { raw, from, unsigned, hash: keccak256(raw) };
  } catch {
    throw new Error(
      "Invalid signed EIP-1559 transaction. Use complete type 2 HEX with an empty access list.",
    );
  }
}
