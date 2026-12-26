import {
  inspectSignedTransaction,
  inspectSigningFile,
  isSupportedChainId,
  parseAddress,
  type DraftChainId,
  type SignedReview,
} from "@txcanvas/core";
import { isHash, toHex, type Hex } from "viem";

type Provider = { request(args: { method: string; params?: unknown[] }): Promise<unknown> };

function active(signal: AbortSignal) {
  if (signal.aborted) throw new Error("Review cancelled.");
}

async function checkWallet(provider: Provider, chainId: DraftChainId, from: string, signal: AbortSignal) {
  active(signal);
  const [chain, accounts] = await Promise.all([
    provider.request({ method: "eth_chainId" }),
    provider.request({ method: "eth_accounts" }),
  ]).catch(() => {
    throw new Error("Unable to verify the wallet. Reconnect and try again.");
  });
  active(signal);
  if (
    chain !== toHex(chainId) ||
    !Array.isArray(accounts) ||
    typeof accounts[0] !== "string" ||
    accounts[0].toLowerCase() !== from.toLowerCase()
  ) {
    throw new Error("Wallet network or account changed. Check the connected wallet and review again.");
  }
}

/** Sign only. Never substitute a wallet method that also sends the transaction. */
export async function signWithWallet(
  provider: Provider,
  chainId: DraftChainId,
  account: string,
  unsignedHex: string,
  signal: AbortSignal,
) {
  if (!isSupportedChainId(chainId)) throw new Error("Unsupported network.");
  active(signal);
  const file = inspectSigningFile(unsignedHex);
  const from = parseAddress(account);
  if (file.chainId !== chainId) throw new Error("The draft targets another network.");
  await checkWallet(provider, chainId, from, signal);
  active(signal);
  let response: unknown;
  try {
    response = await provider.request({
      method: "eth_signTransaction",
      params: [{ ...JSON.parse(file.json), from }],
    });
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === 4001)
      throw new Error("Signature declined. Nothing was broadcast.");
    throw new Error(
      "This wallet could not sign without sending. Download the unsigned file for an external signer.",
    );
  }
  active(signal);
  const raw = typeof response === "object" && response && "raw" in response ? response.raw : response;
  if (typeof raw !== "string") throw new Error("The wallet did not return signed HEX.");
  const signed = await inspectSignedTransaction(raw);
  if (
    signed.unsigned.chainId !== chainId ||
    signed.from !== from ||
    signed.unsigned.hex.toLowerCase() !== file.hex.toLowerCase()
  )
    throw new Error(
      "The signed account or transaction differs from the review. Discarded the wallet result.",
    );
  await checkWallet(provider, chainId, from, signal);
  return signed;
}

/** The provider may have received the payload even though it did not acknowledge its hash. */
export class SubmissionUnconfirmed extends Error {}

export function createSubmissionClient(chainId: DraftChainId, endpoint: string, signal: AbortSignal) {
  if (!isSupportedChainId(chainId)) throw new Error("Unsupported network.");
  const pending = new Set<Hex>();
  let sequence = 0;
  async function request(method: string, params: unknown[]) {
    active(signal);
    const id = ++sequence;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      });
      if (!response.ok) throw new Error();
      const body = await response.json();
      if (body.id !== id || body.jsonrpc !== "2.0" || "error" in body || !("result" in body))
        throw new Error();
      return body.result as unknown;
    } catch {
      if (method === "eth_sendRawTransaction")
        throw new SubmissionUnconfirmed(
          "Submission was not confirmed. Check the transaction hash before any retry.",
        );
      throw new Error("The network check failed. Verify your RPC endpoint and try again.");
    }
  }
  async function checkNetwork() {
    if ((await request("eth_chainId", [])) !== toHex(chainId))
      throw new Error("RPC network mismatch. No transaction submitted.");
  }
  return {
    async broadcast(review: SignedReview, cancelled: AbortSignal) {
      active(signal);
      active(cancelled);
      const expectedHash = review.hash;
      if (pending.has(expectedHash)) throw new Error("Submission is already in progress for this hash.");
      pending.add(expectedHash);
      try {
        const signed = await inspectSignedTransaction(review.raw);
        if (
          signed.unsigned.chainId !== chainId ||
          signed.hash !== expectedHash ||
          signed.from !== review.from ||
          signed.unsigned.hex !== review.unsigned.hex
        )
          throw new Error("The transaction no longer matches the reviewed account, network or hash.");
        active(cancelled);
        await checkNetwork();
        active(cancelled);
        const hash = await request("eth_sendRawTransaction", [signed.raw]);
        if (typeof hash !== "string" || hash.toLowerCase() !== signed.hash)
          throw new SubmissionUnconfirmed(
            "RPC returned a different hash. Check the local transaction hash before any retry.",
          );
        return signed.hash;
      } finally {
        pending.delete(expectedHash);
      }
    },
    async receipt(hash: Hex) {
      if (!isHash(hash)) throw new Error("Enter a 32-byte transaction hash.");
      await checkNetwork();
      const receipt = await request("eth_getTransactionReceipt", [hash]);
      active(signal);
      if (receipt === null) return null;
      if (
        typeof receipt === "object" &&
        "transactionHash" in receipt &&
        receipt.transactionHash === hash &&
        "status" in receipt &&
        (receipt.status === "0x1" || receipt.status === "0x0") &&
        "blockNumber" in receipt &&
        typeof receipt.blockNumber === "string" &&
        /^0x(?:0|[1-9a-f][0-9a-f]{0,15})$/.test(receipt.blockNumber)
      ) {
        return { success: receipt.status === "0x1", block: BigInt(receipt.blockNumber) };
      }
      throw new Error("The RPC did not return a valid receipt for this hash.");
    },
  };
}
