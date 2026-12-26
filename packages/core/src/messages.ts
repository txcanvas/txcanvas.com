import {
  hashMessage,
  hashTypedData,
  isAddress,
  isHex,
  recoverAddress,
  stringToHex,
  type Hex,
} from "viem";
import { isSupportedChainId } from "./chains";
import { parseAddress, type DraftChainId } from "./transaction";

export type MessageFormat = "text" | "typed";
export type MessageReview = { chainId: DraftChainId; digest: Hex } & (
  | { format: "text"; text: string; payload: Hex }
  | { format: "typed"; domain: Record<string, unknown>; primaryType: string; payload: string }
);

type Field = { name: string; type: string };
type Types = Record<string, Field[]>;
const domainTypes = {
  name: "string",
  version: "string",
  chainId: "uint256",
  verifyingContract: "address",
  salt: "bytes32",
};

function record(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected a JSON object.");
}

function exact(value: Record<string, unknown>, names: string[]) {
  if (Object.keys(value).length !== names.length || names.some((name) => !Object.hasOwn(value, name))) {
    throw new Error("Missing or extra JSON fields. Every field must match the declared schema.");
  }
}

function checkText(text: string) {
  // Preserve normal spaces and LF exactly. Reject invisible characters, bidi overrides and lone surrogates.
  if (/[\p{Cc}\p{Cf}\p{Cs}\p{Z}\p{Default_Ignorable_Code_Point}]/u.test(text.replace(/[ \n]/g, ""))) {
    throw new Error("Remove invisible or control characters. Use ordinary spaces and line breaks.");
  }
}

function parseJson(text: string) {
  let value: unknown;
  let matches: boolean;
  try {
    value = JSON.parse(text);
    // Normalize only whitespace and quoted strings. A duplicate key or rounded numeric token
    // changes the round-trip, including when one copy of a key uses Unicode escapes.
    const compact = text.replace(/"(?:[^"\\]|\\.)*"|\s+/g, (token) =>
      token.startsWith('"') ? JSON.stringify(JSON.parse(token)) : "",
    );
    matches = JSON.stringify(value) === compact;
  } catch {
    throw new Error("Enter valid EIP-712 JSON.");
  }
  if (!matches) throw new Error("Remove duplicate keys and quote large integers as decimal strings.");
  record(value);
  exact(value, ["types", "primaryType", "domain", "message"]);
  return value;
}

function identifier(name: unknown): asserts name is string {
  if (
    typeof name !== "string" ||
    !/^[A-Za-z_]\w*$/.test(name) ||
    Object.hasOwn(Object.prototype, name) ||
    name === "prototype"
  )
    throw new Error("Invalid or reserved EIP-712 identifier.");
}

function schema(input: unknown, primaryType: string, domain: Record<string, unknown>) {
  record(input);
  const types: Types = {};
  for (const [name, fields] of Object.entries(input)) {
    identifier(name);
    if (!Array.isArray(fields) || !fields.length)
      throw new Error("Each type needs a nonempty field list.");
    const seen = new Set<string>();
    types[name] = fields.map((field: unknown) => {
      record(field);
      exact(field, ["name", "type"]);
      identifier(field.name);
      if (seen.has(field.name)) throw new Error("Duplicate field name in type declaration.");
      seen.add(field.name);
      if (typeof field.type !== "string" || !/^[A-Za-z_]\w*(?:\[(?:[1-9]\d*)?\])*$/.test(field.type)) {
        throw new Error("Invalid EIP-712 field type.");
      }
      const base = field.type.split("[")[0];
      identifier(base);
      if (base === "EIP712Domain") throw new Error("Domain fields cannot appear as a message type.");
      return { name: field.name, type: field.type };
    });
  }
  const domainFields = Object.entries(domainTypes)
    .filter(([name]) => Object.hasOwn(domain, name))
    .map(([name, type]) => ({ name, type }));
  exact(
    domain,
    domainFields.map(({ name }) => name),
  );
  if (types.EIP712Domain && JSON.stringify(types.EIP712Domain) !== JSON.stringify(domainFields)) {
    throw new Error("The EIP712Domain schema must match the standard fields in order.");
  }
  types.EIP712Domain = domainFields;
  if (primaryType === "EIP712Domain" || !Object.hasOwn(types, primaryType)) {
    throw new Error("Declare the primary message type.");
  }
  // Walk declarations too, so an empty array cannot hide an unrelated or missing type.
  const used = new Set(["EIP712Domain"]);
  function visit(name: string, depth: number) {
    if (depth > 16) throw new Error("Typed data is too deeply nested.");
    if (used.has(name) || !Object.hasOwn(types, name)) return;
    used.add(name);
    for (const field of types[name]) visit(field.type.split("[")[0], depth + 1);
  }
  visit(primaryType, 0);
  if (used.size !== Object.keys(types).length) throw new Error("Remove unused type declarations.");
  return types;
}

function validate(type: string, value: unknown, types: Types, depth = 0): void {
  if (depth > 16) throw new Error("Typed data is too deeply nested.");
  if (type.endsWith("]")) {
    const start = type.lastIndexOf("[");
    const length = type.slice(start + 1, -1);
    if (!Array.isArray(value) || (length && String(value.length) !== length)) {
      throw new Error("Array length or type does not match its declaration.");
    }
    for (const item of value) validate(type.slice(0, start), item, types, depth + 1);
    return;
  }
  if (Object.hasOwn(types, type)) {
    record(value);
    exact(
      value,
      types[type].map(({ name }) => name),
    );
    for (const field of types[type]) validate(field.type, value[field.name], types, depth + 1);
    return;
  }
  if (/^u?int\d+$/.test(type)) {
    if (typeof value === "number" && Number.isSafeInteger(value)) return;
    if (typeof value === "string" && /^(0|-?[1-9]\d{0,77})$/.test(value)) return;
    throw new Error("Use whole numbers. Quote large integers as decimal strings.");
  }
  if (type === "bool" && typeof value === "boolean") return;
  if (type === "string" && typeof value === "string") return checkText(value);
  if (type === "address" && typeof value === "string" && isAddress(value)) return;
  if (/^bytes\d*$/.test(type) && isHex(value, { even: true })) return;
  throw new Error("Message value does not match its declared type.");
}

export function reviewMessage(
  format: MessageFormat,
  input: string,
  chainId: DraftChainId,
): MessageReview {
  if (!isSupportedChainId(chainId)) throw new Error("Select a supported network.");
  if (
    typeof input !== "string" ||
    input.length > 65536 ||
    new TextEncoder().encode(input).length > 65536
  ) {
    throw new Error("Use a message up to 64 KiB.");
  }
  if (!input.trim()) throw new Error("Enter a message to review.");
  if (format === "text") {
    checkText(input);
    if (/^(?:0x[0-9a-f]*|[0-9a-f]{64})$/i.test(input.trim())) {
      throw new Error("Use readable text. Raw HEX and digest signing are disabled.");
    }
    return { format, chainId, text: input, payload: stringToHex(input), digest: hashMessage(input) };
  }
  if (format !== "typed") throw new Error("Choose text or EIP-712 typed data.");
  const { domain, primaryType, types: rawTypes, message } = parseJson(input);
  identifier(primaryType);
  record(domain);
  record(message);
  if (domain.chainId !== chainId && domain.chainId !== String(chainId)) {
    throw new Error("The domain chainId must match the selected network.");
  }
  const types = schema(rawTypes, primaryType, domain);
  validate("EIP712Domain", domain, types);
  validate(primaryType, message, types);
  const typed = { types, primaryType, domain: { ...domain, chainId }, message };
  try {
    return {
      format,
      chainId,
      primaryType,
      domain: typed.domain,
      payload: JSON.stringify(typed, null, 2),
      digest: hashTypedData(typed),
    };
  } catch {
    throw new Error("Invalid EIP-712 types, integer ranges or byte lengths.");
  }
}

/** EOA verification only. No RPC, smart-account calls or wallet interaction. */
export async function verifyMessageSignature(
  review: MessageReview,
  signature: string,
  expectedAddress: string,
) {
  const expected = parseAddress(expectedAddress);
  const raw = signature.trim();
  if (raw.length !== 132 || !isHex(raw)) throw new Error("Enter a 65-byte EOA signature in HEX.");
  try {
    const signer = await recoverAddress({ hash: review.digest, signature: raw });
    return { signer, matches: signer === expected };
  } catch {
    throw new Error("Invalid EOA signature. Verify the message format and signature.");
  }
}
