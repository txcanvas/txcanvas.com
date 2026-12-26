import {
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  maxUint256,
  parseAbi,
  parseAbiParameters,
  stringToHex,
  toHex,
} from "viem";
import { buildTransaction, parseAddress, type Transaction } from "./transaction";

const governorAbi = parseAbi([
  "function castVote(uint256 proposalId, uint8 support)",
  "function castVoteWithReason(uint256 proposalId, uint8 support, string reason)",
  "function propose(address[] targets, uint256[] values, bytes[] calldatas, string description)",
]);

export const MAX_GOVERNOR_CALLS = 32;
export const governorChoices = ["Against", "For", "Abstain"] as const;
export type GovernorAction = { to: string; value: string; data: string };

function proposalNumber(input: string) {
  const id = input.trim();
  if (!/^(?:[0-9]{1,78}|0x[0-9a-fA-F]{1,64})$/.test(id) || BigInt(id) > maxUint256) {
    throw new Error("Enter a uint256 proposal ID in decimal or 0x-prefixed hex.");
  }
  return BigInt(id);
}

function checkText(text: string) {
  // A change in whitespace changes a proposal ID. Never normalize the text being encoded.
  if (!text.trim() || text.length > 16384)
    throw new Error("Enter 1 to 16,384 characters of visible text.");
  if (/[\p{Cc}\p{Cf}\p{Cs}\p{Z}\p{Default_Ignorable_Code_Point}]/u.test(text.replace(/[ \n]/g, ""))) {
    throw new Error("Remove invisible or control characters. Use ordinary spaces and line breaks.");
  }
}

export function buildGovernorVote(input: {
  governor: string;
  proposalId: string;
  choice: string;
  reason?: string;
}) {
  const to = parseAddress(input.governor);
  const proposalId = proposalNumber(input.proposalId);
  const support = governorChoices.findIndex((choice) => choice === input.choice);
  if (support < 0) throw new Error("Choose Against, For or Abstain.");
  const reason = input.reason ?? "";
  if (reason) checkText(reason);
  const data = reason
    ? encodeFunctionData({
        abi: governorAbi,
        functionName: "castVoteWithReason",
        args: [proposalId, support, reason],
      })
    : encodeFunctionData({ abi: governorAbi, functionName: "castVote", args: [proposalId, support] });
  return {
    kind: "vote" as const,
    tx: { to, value: 0n, data },
    signature: reason ? "castVoteWithReason(uint256,uint8,string)" : "castVote(uint256,uint8)",
    proposalId,
    idHex: toHex(proposalId, { size: 32 }),
    support,
    reason,
  };
}

export function buildGovernorProposal(input: {
  governor: string;
  description: string;
  calls: readonly GovernorAction[];
  expectedId?: string;
}) {
  const to = parseAddress(input.governor);
  checkText(input.description);
  if (input.calls.length < 1 || input.calls.length > MAX_GOVERNOR_CALLS) {
    throw new Error("Enter between 1 and " + MAX_GOVERNOR_CALLS + " calls.");
  }
  const calls: Transaction[] = [];
  let chars = 0;
  for (const action of input.calls) {
    chars += Math.max(0, action.data.trim().length - 2);
    if (chars > 2 * 131072) throw new Error("Limit combined calldata to 128 KiB.");
    try {
      calls.push(buildTransaction(action));
    } catch (cause) {
      throw new Error(
        "Call " + (calls.length + 1) + ". " + (cause instanceof Error ? cause.message : "Check inputs."),
      );
    }
  }
  const targets = calls.map((tx) => tx.to);
  const values = calls.map((tx) => tx.value);
  const calldatas = calls.map((tx) => tx.data);
  const descriptionHash = keccak256(stringToHex(input.description));
  // Governor.hashProposal uses abi.encode and omits both chain ID and contract address.
  const idHex = keccak256(
    encodeAbiParameters(parseAbiParameters("address[], uint256[], bytes[], bytes32"), [
      targets,
      values,
      calldatas,
      descriptionHash,
    ]),
  );
  const proposalId = BigInt(idHex);
  const matches = input.expectedId?.trim() ? proposalNumber(input.expectedId) === proposalId : undefined;
  const data = encodeFunctionData({
    abi: governorAbi,
    functionName: "propose",
    args: [targets, values, calldatas, input.description],
  });
  return {
    kind: "proposal" as const,
    tx: { to, value: 0n, data },
    signature: "propose(address[],uint256[],bytes[],string)",
    proposalId,
    idHex,
    matches,
    description: input.description,
    descriptionHash,
    calls,
    total: values.reduce((sum, value) => sum + value, 0n),
  };
}
