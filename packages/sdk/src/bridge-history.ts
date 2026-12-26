import { bridgeTransfer, isBridgeDepositSource, type BridgeTransfer } from "@txcanvas/core";
import type { Address, Hex } from "viem";
import { trackCctp } from "./cctp";
import { verifyTrackedDelivery } from "./delivery-discovery";
import { verifyArbWithdrawal } from "./arb-withdrawal";
import { verifyTrackedStandardDelivery } from "./standard-delivery";
import { verifyArbDeposit } from "./arb-deposit";
import { trackWithdrawal, type WithdrawalReport } from "./withdrawals";

export type TransferStatus = {
  status: WithdrawalReport["status"] | "delivered" | "executed" | "ready-to-retry" | "expired" | "ready";
  detail: string;
  destinationHash?: Hex;
  recipient?: Address;
  amount?: bigint;
  symbol?: string;
  decimals?: number;
};

type Lookup = {
  transfer: BridgeTransfer;
  sourceUrl: string;
  destinationUrl: string;
  offline: boolean;
  confirmed: boolean;
  signal: AbortSignal;
  scan?: boolean;
  historical?: boolean;
};

// Project evidence onto read-only fields. Neither calls nor simulation results
// in history are a substitute for a fresh review in the claim/retry tools.
export async function checkBridgeTransfer(request: Lookup): Promise<TransferStatus> {
  const { sourceUrl, destinationUrl, offline, confirmed, scan, historical } = request;
  const { source, destination, kind, hash, destinationHash } = bridgeTransfer(request.transfer);
  request.signal.throwIfAborted();
  if (offline !== false || confirmed !== true) throw new Error("Go online and confirm receipt checks first.");
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
  const common = {
    source,
    destination,
    sourceUrl,
    destinationUrl,
    hash,
    destinationHash,
    offline,
    confirmed,
    signal,
  };
  if (kind === "ETH" || kind === "USDT0") {
    const result = await verifyTrackedDelivery({
      ...common,
      asset: kind,
      scan: scan === true,
      historical: historical !== false,
    });
    const { status, detail, recipient, received } = result;
    return {
      status,
      detail,
      recipient,
      amount: received,
      symbol: kind === "USDT0" && destination === 1 ? "USDT" : kind,
      decimals: kind === "ETH" ? 18 : 6,
      destinationHash: result.destinationHash,
    };
  }
  if (kind === "USDC") {
    const report = await trackCctp({ ...common, discover: true, historical });
    if (report.status === "paid") {
      return {
        status: "delivered",
        detail: "The destination receipt matches the burn and net USDC mint.",
        destinationHash: report.receipt,
        recipient: report.recipient,
        amount: report.paid,
        decimals: 6,
        symbol: "USDC",
      };
    }
    if (report.status === "claimed")
      return {
        status: "executed",
        detail: "The nonce was used. Supply a successful mint hash to verify the payment.",
      };
    if (report.status === "retry")
      return {
        status: "ready-to-retry",
        detail: "Mint reverted. Check again in Track & receive before retrying the destination mint.",
      };
    if (report.status === "expired")
      return { status: "expired", detail: "Open Track & receive to review attestation renewal." };
    if (report.status === "ready")
      return { status: "ready", detail: "The attestation is ready. Review the mint in Track & receive." };
    return { status: "pending", detail: "Waiting for Circle confirmation or the destination receipt." };
  }
  if (isBridgeDepositSource(destination) && kind === "standard" && !destinationHash) {
    const { status, detail, recipient, amount, symbol, decimals, messageHash } = await trackWithdrawal({
      source,
      parent: destination,
      sourceUrl,
      parentUrl: destinationUrl,
      hash,
      offline,
      confirmed,
      signal,
    });
    if (status !== "claimed" && !(status === "failed" && messageHash))
      return { status, detail, recipient, amount, symbol, decimals };
  }
  const params = { ...common, historical: historical !== false };
  const result =
    kind === "standard"
      ? await verifyTrackedStandardDelivery(params)
      : isBridgeDepositSource(destination)
        ? await verifyArbWithdrawal(params)
        : await verifyArbDeposit({ ...params, discover: true });
  const { status, detail, recipient, amount, symbol, decimals } = result;
  return { status, detail, recipient, amount, symbol, decimals, destinationHash: result.destinationHash };
}
