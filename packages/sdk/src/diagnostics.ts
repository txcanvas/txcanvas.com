import { decodeAssetCall, encodeCall, type Transaction } from "@txcanvas/core";
import { eventHints } from "./events";
import {
  type Address,
  decodeErrorResult,
  decodeFunctionData,
  encodeFunctionData,
  erc20Abi,
  type Hex,
  isHex,
  multicall3Abi,
  parseAbi,
  toHex,
} from "viem";

export function rpcQuantity(value: unknown): bigint {
  if (typeof value !== "string" || !/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i.test(value)) {
    throw new Error("Invalid RPC quantity.");
  }
  return BigInt(value);
}

const tokenErrors = parseAbi([
  "error Panic(uint256 code)",
  "error Error(string message)",
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  "error ERC20InvalidSender(address sender)",
  "error ERC20InvalidReceiver(address receiver)",
  "error ERC20InvalidApprover(address approver)",
  "error ERC20InvalidSpender(address spender)",
]);

// Treat revert payloads as untrusted. Only surface known names, numbers and selectors.
function explainFailure(data: Hex) {
  if (data.length < 10) return "Execution failed without a recognizable error selector.";
  try {
    const { errorName, args } = decodeErrorResult({ abi: tokenErrors, data });
    if (errorName === "Panic") return "Solidity panic " + toHex(args[0]) + ".";
    if (errorName === "Error") return "Contract reverted with Error(string).";
    if (errorName === "ERC20InsufficientAllowance" || errorName === "ERC20InsufficientBalance") {
      return `${errorName} · ${args[1]} available, ${args[2]} needed (base units).`;
    }
    return errorName;
  } catch {
    return "Unknown or malformed error " + data.slice(0, 10) + ".";
  }
}

function tokenOperation(data: Hex, sender: Address) {
  if (data.length !== 138 && data.length !== 202) return;
  try {
    const call = decodeFunctionData({ abi: erc20Abi, data });
    if (
      call.functionName !== "transfer" &&
      call.functionName !== "approve" &&
      call.functionName !== "transferFrom"
    )
      return;
    if (encodeFunctionData({ abi: erc20Abi, ...call }) !== data.toLowerCase()) return;
    if (call.functionName === "transferFrom") {
      return { method: call.functionName, owner: call.args[0], recipient: call.args[1], spender: sender };
    }
    return {
      method: call.functionName,
      owner: sender,
      recipient: call.args[0],
      spender: call.functionName === "approve" ? call.args[0] : undefined,
    };
  } catch {
    // Arbitrary builder calldata can have the same length as a token call.
    return;
  }
}

type Reading = {
  kind: "ETH" | "Token" | "Allowance" | "ERC-1155" | "NFT owner" | "Operator";
  address: Address;
  spender?: Address;
  tokenId?: string;
};

type CallResult = {
  logs?: unknown;
  status: Hex;
  returnData: Hex;
  gasUsed: Hex;
  error?: { data?: Hex };
};

function readWord(call: CallResult) {
  if (
    call?.status !== "0x1" ||
    call.error ||
    typeof call.returnData !== "string" ||
    !/^0x[0-9a-f]{64}$/i.test(call.returnData)
  )
    return null;
  return BigInt(call.returnData);
}

// Each measurement is a real call in the same simulated block as the draft.
// No balance overrides, inferred transfer amounts, or separate latest-state reads.
export function simulationPlan(tx: Transaction, sender: Address, multicall: Address) {
  const operation = tokenOperation(tx.data, sender);
  const readings: Reading[] = [];
  const probes: { to: Address; data: Hex }[] = [];
  for (const address of new Set([sender, tx.to])) {
    readings.push({ kind: "ETH", address });
    probes.push({
      to: multicall,
      data: encodeFunctionData({ abi: multicall3Abi, functionName: "getEthBalance", args: [address] }),
    });
  }
  if (operation) {
    const { owner, recipient, spender } = operation;
    for (const address of new Set([owner, recipient])) {
      readings.push({ kind: "Token", address });
      probes.push({
        to: tx.to,
        data: encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      });
    }
    if (spender) {
      readings.push({ kind: "Allowance", address: owner, spender });
      probes.push({
        to: tx.to,
        data: encodeFunctionData({ abi: erc20Abi, functionName: "allowance", args: [owner, spender] }),
      });
    }
  }
  if (!operation) {
    const parsed = (() => {
      try {
        return decodeAssetCall(tx.data);
      } catch {
        return;
      }
    })();
    if (parsed && Array.isArray(parsed.args)) {
      const [from, recipient, id] = parsed.args;
      const probe = (reading: Reading, signature: string, args: string[]) => {
        readings.push(reading);
        probes.push({ to: tx.to, data: encodeCall(signature, JSON.stringify(args)) });
      };
      if (parsed.signature === "safeTransferFrom(address,address,uint256,uint256,bytes)") {
        for (const address of new Set<Address>([from, recipient])) {
          probe({ kind: "ERC-1155", address, tokenId: id }, "balanceOf(address,uint256)", [address, id]);
        }
      } else if (parsed.signature.startsWith("safeTransferFrom(")) {
        probe({ kind: "NFT owner", address: tx.to, tokenId: id }, "ownerOf(uint256)", [id]);
      } else if (parsed.signature === "setApprovalForAll(address,bool)") {
        probe({ kind: "Operator", address: sender, spender: from }, "isApprovedForAll(address,address)", [
          sender,
          from,
        ]);
      }
    }
  }
  const execution = {
    from: sender,
    to: tx.to,
    data: tx.data,
    value: toHex(tx.value),
    gasPrice: "0x0" as const,
  };
  const calls = [...probes, execution, ...probes];
  return {
    calls,
    decode(results: readonly CallResult[]) {
      if (!Array.isArray(results) || results.length !== calls.length) throw new Error("Incomplete block.");
      const main: CallResult = results[probes.length];
      const data = main.error?.data ?? main.returnData;
      const gasUsed = rpcQuantity(main.gasUsed);
      if (
        gasUsed <= 0n ||
        !isHex(data, { strict: true }) ||
        data.length % 2 !== 0 ||
        (main.status !== "0x0" && main.status !== "0x1") ||
        (main.status === "0x1" && main.error)
      ) {
        throw new Error("Invalid execution result.");
      }
      const changes = readings.map((reading, i) => {
        function measure(result: CallResult) {
          const value = readWord(result);
          if (
            value === null ||
            (reading.kind === "Operator" && value > 1n) ||
            (reading.kind === "NFT owner" && (value === 0n || value >= 1n << 160n))
          )
            return null;
          return value;
        }
        const before = measure(results[i]);
        const after = measure(results[probes.length + 1 + i]);
        const delta =
          before === null || after === null || reading.kind === "NFT owner" || reading.kind === "Operator"
            ? null
            : after - before;
        return { ...reading, before, after, delta };
      });
      const word = readWord(main);
      const failed = main.status === "0x0";
      return {
        failed,
        ...eventHints(failed ? undefined : main.logs),
        reason: failed ? explainFailure(data) : undefined,
        method: operation?.method,
        tokenResult: operation && (word === 0n || word === 1n) ? word === 1n : undefined,
        gasUsed,
        changes,
      };
    },
  };
}
