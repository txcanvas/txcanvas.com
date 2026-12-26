import { toFunctionSelector, toFunctionSignature, type Hex } from "viem";
import { parseFunction } from "./calldata";

export type ImportedFunction = {
  signature: string;
  selector: Hex;
  declaration: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function identifier(name: unknown): string {
  if (typeof name !== "string" || !/^[a-zA-Z_$][\w$]*$/.test(name) || name === "__proto__") {
    throw new Error("Invalid function or parameter name.");
  }
  return name;
}

// Render only validated ABI fields. Never interpolate artifact metadata into a declaration.
function parameters(items: unknown, depth = 0): string {
  if (!Array.isArray(items)) throw new Error("Expected an array of ABI parameters.");
  if (depth > 32) throw new Error("ABI tuples are too deeply nested.");
  return items
    .map((item) => {
      if (
        !isObject(item) ||
        typeof item.type !== "string" ||
        !/^[a-z]+\d*(?:\[(?:[1-9]\d*)?\])*$/.test(item.type)
      ) {
        throw new Error("Invalid ABI parameter type.");
      }
      const name = item.name === undefined || item.name === "" ? "" : " " + identifier(item.name);
      if (/^tuple(?:\[|$)/.test(item.type)) {
        if (!Array.isArray(item.components) || !item.components.length) {
          throw new Error("Each tuple must have components.");
        }
        return "(" + parameters(item.components, depth + 1) + ")" + item.type.slice(5) + name;
      }
      if ("components" in item) throw new Error("Only tuples can have components.");
      return item.type + name;
    })
    .join(", ");
}

function parseEntry(entry: Record<string, unknown>) {
  const name = identifier(entry.name);
  const inputs = parameters(entry.inputs);
  const outputs = parameters(entry.outputs === undefined ? [] : entry.outputs);
  const legacy = entry.constant === true ? "view" : entry.payable === true ? "payable" : "nonpayable";
  const mutability = entry.stateMutability === undefined ? legacy : entry.stateMutability;
  if (typeof mutability !== "string" || !["pure", "view", "payable", "nonpayable"].includes(mutability)) {
    throw new Error("Invalid function state mutability.");
  }
  const declaration = `${name}(${inputs}) ${mutability}` + (outputs ? ` returns (${outputs})` : "");
  // Use the same parser as manual input to validate Solidity types and normalize aliases.
  const fn = parseFunction(declaration);
  return {
    declaration,
    signature: toFunctionSignature(fn),
    selector: toFunctionSelector(fn),
    readable: (fn.stateMutability === "view" || fn.stateMutability === "pure") && fn.outputs.length > 0,
  };
}

/** Parse a JSON ABI or a compiler artifact locally, preserving distinct overloads. */
export function importAbi(json: string, readOnly = false): ImportedFunction[] {
  let source: unknown;
  try {
    source = JSON.parse(json.trim());
  } catch {
    throw new Error("Enter valid JSON for the ABI.");
  }
  const entries = isObject(source) ? source.abi : source;
  if (!Array.isArray(entries)) throw new Error("Expected an ABI array or an artifact with an abi array.");

  const functions = new Map<string, ImportedFunction>();
  for (const [index, entry] of entries.entries()) {
    try {
      if (!isObject(entry) || typeof entry.type !== "string") throw new Error("Expected an ABI item.");
      if (["constructor", "receive", "fallback", "event", "error"].includes(entry.type)) continue;
      if (entry.type !== "function") throw new Error("Unrecognized ABI item type.");
      const { readable, ...fn } = parseEntry(entry);
      if (readOnly && !readable) continue;
      const previous = functions.get(fn.signature);
      if (previous && previous.declaration !== fn.declaration) {
        throw new Error("Conflicting declarations for the same signature.");
      }
      functions.set(fn.signature, fn);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Invalid function.";
      throw new Error(`ABI item ${index + 1}: ${reason}`);
    }
  }
  if (!functions.size) {
    throw new Error(
      readOnly ? "No view or pure functions with return values found." : "No functions found in this ABI.",
    );
  }
  return [...functions.values()];
}
