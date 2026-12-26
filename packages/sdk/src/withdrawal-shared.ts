import type { DraftChainId, Transaction } from "@txcanvas/core";
import type { Address, Hex, PublicClient } from "viem";

/** Only populated after validating the route, user consent and both RPC chain IDs. */
export type WithdrawalInput = {
  chainId: DraftChainId;
  hash: Hex;
  l1: PublicClient;
  l2: PublicClient;
  signal: AbortSignal;
  proofSubmitter?: Address;
};

export type WithdrawalReport = {
  status: "pending" | "waiting" | "ready-to-prove" | "proven" | "ready-to-claim" | "claimed" | "failed";
  detail: string;
  recipient?: Address;
  sender?: Address;
  amount?: bigint;
  symbol?: string;
  decimals?: number;
  messageHash?: Hex;
  evidence?: { label: string; value: string }[];
  action?: { kind: "prove" | "claim"; tx: Transaction };
};
