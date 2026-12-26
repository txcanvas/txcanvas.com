import {
  encodeAbiParameters,
  encodeFunctionData,
  formatEther,
  formatGwei,
  keccak256,
  maxUint256,
  parseAbi,
  parseAbiParameters,
  parseGwei,
  zeroHash,
  type Hex,
} from "viem";
import { mainnet, sepolia } from "viem/chains";
import { buildTransaction, parseAddress, type DraftChainId } from "./transaction";

export const MAX_TASK_BYTES = 256 * 1024;
type Action = { to: string; valueEth: string; data: string };
export type WatchInput = Action & { condition: "utc" | "block" | "gas"; threshold: string };
export type NetworkSample = { blockNumber: bigint; gasPrice: bigint };

function actionDraft(input: Action) {
  if (input.data.length > 2 + 2 * 65536) throw new Error("Limit calldata to 64 KiB.");
  return buildTransaction({ to: input.to, value: input.valueEth, data: input.data });
}

function whole(input: string, label: string) {
  if (!/^\d{1,78}$/.test(input) || BigInt(input) > maxUint256) {
    throw new Error(label + " must be an unsigned integer within uint256.");
  }
  return BigInt(input);
}

function parseThreshold(condition: WatchInput["condition"], value: string) {
  if (condition === "utc") {
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value) || value.startsWith("0000")) {
      throw new Error("Choose a valid UTC date and time with seconds.");
    }
    const ms = Date.parse(value);
    if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value.slice(0, -1) + ".000Z") {
      throw new Error("Choose a valid UTC calendar date and time.");
    }
    return { condition, threshold: value, target: BigInt(ms) };
  }
  if (condition === "block") {
    const target = whole(value, "Block number");
    return { condition, threshold: String(target), target };
  }
  if (condition !== "gas") throw new Error("Choose UTC time, block number or gas price.");
  if (!/^\d{1,78}(?:\.\d{1,9})?$/.test(value)) {
    throw new Error("Enter a gas price in Gwei with at most 9 decimal places.");
  }
  const target = parseGwei(value);
  if (!target || target > maxUint256) throw new Error("Enter a positive gas price within uint256 wei.");
  return { condition, threshold: formatGwei(target), target };
}

export function prepareWatch(input: WatchInput, chainId: DraftChainId) {
  if (chainId !== sepolia.id && chainId !== mainnet.id) throw new Error("Unsupported task network.");
  const tx = actionDraft(input);
  const { condition, threshold, target } = parseThreshold(input.condition, input.threshold.trim());
  const task = {
    version: 1,
    chainId,
    condition,
    threshold,
    to: tx.to,
    valueEth: formatEther(tx.value),
    data: tx.data,
  };
  return { task, target, tx, json: JSON.stringify(task, null, 2) };
}

export type WatchPlan = ReturnType<typeof prepareWatch>;

export function watchReady(plan: WatchPlan, nowMs: number, sample?: NetworkSample) {
  if (plan.task.condition === "utc") return Number.isSafeInteger(nowMs) && BigInt(nowMs) >= plan.target;
  if (
    !sample ||
    typeof sample.blockNumber !== "bigint" ||
    typeof sample.gasPrice !== "bigint" ||
    sample.blockNumber < 0n ||
    sample.gasPrice < 0n ||
    sample.blockNumber > maxUint256 ||
    sample.gasPrice > maxUint256
  ) {
    throw new Error("A valid network sample is required.");
  }
  return plan.task.condition === "block"
    ? sample.blockNumber >= plan.target
    : sample.gasPrice <= plan.target;
}

export function importWatch(source: string, chainId: DraftChainId) {
  // Tasks contain ASCII literals only. Round-tripping the compact JSON rejects duplicate keys,
  // escaped names and extra precision on numeric fields.
  if (source.length > MAX_TASK_BYTES) throw new Error("Limit the task file to 256 KiB.");
  let raw: unknown;
  try {
    raw = JSON.parse(source);
    const compact = source.replace(/"(?:[^"\\]|\\.)*"|\s+/g, (token) => (token[0] === '"' ? token : ""));
    if (JSON.stringify(raw) !== compact) throw new Error();
  } catch {
    throw new Error("Use the original task JSON without duplicate keys or escaped fields.");
  }
  const fields = ["version", "chainId", "condition", "threshold", "to", "valueEth", "data"];
  if (
    !raw ||
    typeof raw !== "object" ||
    Object.keys(raw).length !== fields.length ||
    !fields.every((field) => Object.hasOwn(raw, field))
  )
    throw new Error("Unexpected task fields.");
  const obj = raw as Record<string, unknown>;
  if (
    obj.version !== 1 ||
    !fields.slice(2).every((field) => typeof obj[field] === "string" && /^[!-~]+$/.test(obj[field]))
  ) {
    throw new Error("Use a version 1 task with non-empty text fields.");
  }
  if (obj.chainId !== chainId) throw new Error("Task chain ID does not match the selected network.");
  return prepareWatch(obj as WatchInput, chainId);
}

const timelockAbi = parseAbi([
  "function schedule(address target, uint256 value, bytes data, bytes32 predecessor, bytes32 salt, uint256 delay)",
  "function execute(address target, uint256 value, bytes payload, bytes32 predecessor, bytes32 salt) payable",
]);

function word(value: string): Hex {
  if (!/^0x[\da-fA-F]{64}$/.test(value))
    throw new Error("Enter a 32-byte hex salt and a valid optional predecessor.");
  return value as Hex;
}

export function buildTimelock(
  input: Action & {
    controller: string;
    mode: "schedule" | "execute";
    delay: string;
    predecessor: string;
    salt: string;
  },
) {
  const to = parseAddress(input.controller);
  const action = actionDraft(input);
  const salt = word(input.salt.trim());
  const predecessor = word(input.predecessor.trim() || zeroHash);
  const args = [action.to, action.value, action.data, predecessor, salt] as const;
  const operationId = keccak256(
    encodeAbiParameters(parseAbiParameters("address, uint256, bytes, bytes32, bytes32"), args),
  );
  if (input.mode !== "schedule" && input.mode !== "execute")
    throw new Error("Choose schedule or execute.");
  const delay = input.mode === "schedule" ? whole(input.delay.trim(), "Delay in seconds") : undefined;
  if (delay !== undefined && delay > (1n << 64n) - 1n)
    throw new Error("Use a delay within uint64 seconds.");
  const data =
    delay === undefined
      ? encodeFunctionData({ abi: timelockAbi, functionName: "execute", args })
      : encodeFunctionData({ abi: timelockAbi, functionName: "schedule", args: [...args, delay] });
  // These templates use ETH from the controller itself. Never implicitly charge the caller.
  return {
    tx: { to, value: 0n, data },
    action,
    mode: input.mode,
    salt,
    predecessor,
    operationId,
    delay,
  };
}
