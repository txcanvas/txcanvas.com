import { useEffect, useRef, useState } from "react";
import { useConnection } from "wagmi";
import { FileSignature, Download, ArrowRight } from "lucide-react";
import { signWithWallet } from "@txcanvas/sdk";
import { isProductionChain, type SignedReview } from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { useNetwork } from "@/lib/network";
import { downloadText } from "@/lib/download";
import { ErrorNote, useRequest } from "./common";

export function WalletSign({
  hex,
  sender,
  openBroadcast,
}: {
  hex: string;
  sender?: string;
  openBroadcast: (raw: string) => void;
}) {
  const network = useNetwork();
  const { address, chainId, connector } = useConnection();
  const [consent, setConsent] = useState(false);
  const request = useRequest<SignedReview>();
  const action = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      action.current?.abort();
    },
    [],
  );
  if (network.offline) return null;
  if (!address || !connector)
    return (
      <p className="mt-4 text-[13px] text-muted-foreground">
        Connect a wallet before review to request a signature, or download the unsigned file below.
      </p>
    );
  if (chainId !== network.chainId || sender?.toLowerCase() !== address.toLowerCase())
    return (
      <ErrorNote>Signing disabled. Check the wallet network and sender address, then review again.</ErrorNote>
    );
  const signed = request.result;
  function cancel() {
    action.current?.abort();
    request.reset();
    setConsent(false);
  }
  return (
    <div className="mt-5 grid min-w-0 gap-3 rounded-xl border border-line bg-inset p-4 text-[13px]">
      <h3 className="font-medium">Wallet signature · {network.name}</h3>
      <p className="break-all font-mono">{address}</p>
      {signed ? (
        <>
          <p role="status" className="text-emerald-300">
            Signature verified against this draft and account. Not broadcast.
          </p>
          <p className="break-all font-mono">Hash {signed.hash}</p>
          <p>Keep signed HEX private. Anyone with a copy can submit it.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => downloadText("txcanvas-signed-" + chainId + ".hex", signed.raw)}
            >
              <Download /> Save signed HEX
            </Button>
            <Button type="button" onClick={() => openBroadcast(signed.raw)}>
              Open broadcast review <ArrowRight />
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="leading-relaxed text-muted-foreground">
            Your wallet must support signing without submission. A signed transaction can be broadcast by
            anyone who has it.
            {isProductionChain(network.chainId) && " This signature can authorize spending real assets."}
          </p>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={consent}
              disabled={request.pending}
              onChange={(e) => setConsent(e.target.checked)}
            />
            I reviewed the {network.name} account, destination, value, data, nonce and fees. Sign only.
          </label>
          <ErrorNote>{request.error}</ErrorNote>
          {request.pending ? (
            <div className="grid gap-2">
              <p role="status">
                Waiting for wallet approval. Reject the prompt in your wallet to cancel signing.
              </p>
              <Button type="button" variant="outline" onClick={cancel}>
                Stop waiting
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              disabled={!consent}
              onClick={() => {
                if (!consent || request.pending || !connector) return;
                setConsent(false);
                const controller = new AbortController();
                action.current = controller;
                void request.run(async () => {
                  const provider = await connector.getProvider().catch(() => undefined);
                  if (!provider || typeof provider !== "object" || !("request" in provider))
                    throw new Error("Reconnect your wallet and review again.");
                  return signWithWallet(
                    provider as Parameters<typeof signWithWallet>[0],
                    network.chainId,
                    address,
                    hex,
                    AbortSignal.any([controller.signal, network.signal]),
                  );
                });
              }}
            >
              <FileSignature /> Sign in wallet
            </Button>
          )}
        </>
      )}
    </div>
  );
}
