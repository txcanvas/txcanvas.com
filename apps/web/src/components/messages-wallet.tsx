import { useEffect, useRef, useState } from "react";
import { FileSignature } from "lucide-react";
import { toHex, type Address } from "viem";
import type { Connector } from "wagmi";
import { isProductionChain, verifyMessageSignature, type MessageReview } from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, useRequest } from "./common";

type Provider = {
  request(args: {
    method: "eth_chainId" | "eth_accounts" | "personal_sign" | "eth_signTypedData_v4";
    params?: string[];
  }): Promise<unknown>;
};

async function sign(connector: Connector, review: MessageReview, account: Address, signal: AbortSignal) {
  function active() {
    if (signal.aborted) throw new Error("Message review cancelled.");
  }
  active();
  const injected = await Promise.resolve()
    .then(() => connector.getProvider())
    .catch(() => undefined);
  if (
    !injected ||
    typeof injected !== "object" ||
    !("request" in injected) ||
    typeof injected.request !== "function"
  )
    throw new Error("Reconnect a compatible wallet.");
  const provider = injected as Provider;
  async function check() {
    active();
    let chain: unknown;
    let accounts: unknown;
    try {
      [chain, accounts] = await Promise.all([
        provider.request({ method: "eth_chainId" }),
        provider.request({ method: "eth_accounts" }),
      ]);
    } catch {
      throw new Error("Unable to check wallet account and network.");
    }
    active();
    if (
      chain !== toHex(review.chainId) ||
      !Array.isArray(accounts) ||
      typeof accounts[0] !== "string" ||
      accounts[0].toLowerCase() !== account.toLowerCase()
    ) {
      throw new Error("The wallet account or network changed. Review the message again.");
    }
  }
  await check();
  active();
  let signature: unknown;
  try {
    signature =
      review.format === "text"
        ? await provider.request({ method: "personal_sign", params: [review.payload, account] })
        : await provider.request({ method: "eth_signTypedData_v4", params: [account, review.payload] });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === 4001) {
      throw new Error("Signature declined.");
    }
    throw new Error("The wallet could not sign this message. No other signing method was attempted.");
  }
  active();
  if (typeof signature !== "string") throw new Error("The wallet did not return an EOA signature.");
  const result = await verifyMessageSignature(review, signature, account);
  if (!result.matches) throw new Error("Signature does not match the reviewed message and account.");
  await check();
  active();
  return signature.trim();
}

export function MessageWallet({
  connector,
  account,
  review,
}: {
  connector: Connector;
  account: Address;
  review: MessageReview;
}) {
  const network = useNetwork();
  const [confirmed, setConfirmed] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const action = useRef<AbortController | null>(null);
  const request = useRequest<string>();
  useEffect(() => () => action.current?.abort(), []);
  const ready = confirmed && accepted && !network.offline && network.chainId === review.chainId;
  function submit() {
    if (!ready || request.pending || action.current) return;
    const controller = new AbortController();
    action.current = controller;
    setConfirmed(false);
    setAccepted(false);
    void request
      .run(() => sign(connector, review, account, AbortSignal.any([network.signal, controller.signal])))
      .finally(() => {
        if (action.current === controller) action.current = null;
      });
  }
  return (
    <div className="grid min-w-0 gap-3 border-t border-line pt-4 text-[13px] leading-relaxed">
      <h3 className="text-sm font-medium">Wallet signature · {network.name}</h3>
      {request.result ? (
        <>
          <p role="status" className="text-emerald-300">
            Signature verified for the expected signer.
          </p>
          <CodeOutput text={request.result} label="Copy signature" />
          <p className="text-amber-200">
            Keep this signature private. Others can use it to exercise the authorization.
          </p>
        </>
      ) : request.pending ? (
        <>
          <p role="status">Waiting for wallet approval. Reject the wallet prompt to cancel signing.</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              action.current?.abort();
              action.current = null;
              request.reset();
            }}
          >
            Stop waiting
          </Button>
        </>
      ) : (
        <>
          <p className="text-amber-200">
            A signature may authorize a login, token spending or an order without an onchain transaction here.
            {isProductionChain(network.chainId) && " Mainnet signatures can authorize spending real assets."}
          </p>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I verified the signer and every{" "}
            {review.format === "text" ? "line of text" : "domain and message field"}.
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
            />
            I understand the authorization and want to sign with my {network.name} account.
          </label>
          <ErrorNote>{request.error}</ErrorNote>
          <Button type="button" disabled={!ready} onClick={submit}>
            <FileSignature /> Sign message in wallet
          </Button>
        </>
      )}
    </div>
  );
}
