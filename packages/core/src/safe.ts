import { validatedDraft, type Transaction, type DraftChainId } from "./transaction";

import { isArbitrumDeposit } from "./bridge";

export function validatedSafeCall(tx: Transaction, chainId: DraftChainId) {
  const draft = validatedDraft(tx, chainId);
  if (isArbitrumDeposit(chainId, draft)) {
    throw new Error("Arbitrum Inbox deposits from a Safe can credit an aliased address. Use a direct sender without code.");
  }
  return draft;
}

/** Safe Transaction Builder v1 raw CALL format. The Safe proposes its own nonce and gas. */
export function prepareSafeBatch(
  transactions: readonly Transaction[],
  chainId: DraftChainId,
  createdAt: number,
) {
  if (!transactions.length) throw new Error("A Safe batch needs at least one transaction.");
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) throw new Error("Invalid creation time.");
  return JSON.stringify(
    {
      version: "1.0",
      chainId: String(chainId),
      createdAt,
      meta: {
        name: "TxCanvas batch",
        description: "Verify the Safe account, network and call data before proposing.",
      },
      transactions: transactions.map((tx) => {
        const { to, value, data } = validatedSafeCall(tx, chainId);
        return { to, value: value.toString(), data, contractMethod: null, contractInputsValues: null };
      }),
    },
    null,
    2,
  );
}
