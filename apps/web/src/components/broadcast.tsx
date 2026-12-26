import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useBridgeHistory } from "./use-bridge-history";
import { SubmissionUnconfirmed } from "@txcanvas/sdk";
import { FileCheck2, Radio, RotateCcw } from "lucide-react";
import { formatEther } from "viem";
import {
  isProductionChain,
  inspectSignedTransaction,
  recognizeBridgeSend,
  MAX_SIGNING_FILE_BYTES,
  type SignedReview,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { networks } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, CopyButton, ErrorNote, Field, Row, useRequest } from "./common";
import { CalldataSummary, FeeSummary } from "./transaction-details";

// Only keep hashes, never reusable signed payloads. Prevent repeated sends across tool changes in this tab.
type Status = "pending" | "unknown" | "accepted" | "mined";
const submissions = new Map<string, Status>();
const listeners = new Set<() => void>();
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}
function setStatus(hash: string, state?: Status) {
  if (state) submissions.set(hash, state);
  else submissions.delete(hash);
  for (const notify of listeners) notify();
}

function SignedDetails({ review }: { review: SignedReview }) {
  const { chainId, submission, name, endpoint } = useNetwork();
  const history = useBridgeHistory();
  const [historyNote, setHistoryNote] = useState("");
  const { hash, from, unsigned } = review;
  const { tx, fees, maxGasCost } = unsigned;
  const compatible = chainId === unsigned.chainId;
  const [consent, setConsent] = useState(false);
  const status = useSyncExternalStore(
    subscribe,
    () => submissions.get(hash),
    () => undefined,
  );
  const submit = useRequest<string>();
  const receipt = useRequest<{ success: boolean; block: bigint } | null>();
  const operation = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      operation.current?.abort();
    },
    [],
  );

  function send() {
    if (!compatible || !submission || !consent || submissions.has(hash) || submit.pending || receipt.result)
      return;
    const controller = new AbortController();
    operation.current = controller;
    setConsent(false);
    receipt.reset();
    setStatus(hash, "pending");
    void submit.run(async () => {
      try {
        const result = await submission.broadcast(review, controller.signal);
        setStatus(hash, "accepted");
        try {
          const route = recognizeBridgeSend(chainId, tx);
          if (route) {
            history.save({ ...route, hash, addedAt: Date.now() });
            setHistoryNote("Saved in Bridge history. Select the destination there to check delivery.");
          }
        } catch {
          setHistoryNote("Could not add this transfer to Bridge history. Keep the hash for a manual lookup.");
        }
        return result;
      } catch (e) {
        setStatus(hash, e instanceof SubmissionUnconfirmed ? "unknown" : undefined);
        throw e;
      }
    });
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <dl className="grid gap-3">
        <Row label="Network">
          {networks[unsigned.chainId].name} · {unsigned.chainId}
        </Row>
        <Row label="Signer">
          <span className="font-mono text-xs">{from}</span>
        </Row>
        <Row label="To">
          <span className="font-mono text-xs">{tx.to}</span>
        </Row>
        <Row label="Native value">{formatEther(tx.value)} ETH</Row>
        <Row label="Access list">Empty</Row>
      </dl>
      <CalldataSummary data={tx.data} tx={tx} />
      <FeeSummary chainId={unsigned.chainId} fees={fees} value={tx.value} maxGasCost={maxGasCost} />
      <div className="grid min-w-0 gap-2">
        <h3>Calldata</h3>
        <pre className="max-h-48 overflow-auto rounded-md bg-inset p-3 text-xs break-all whitespace-pre-wrap">
          {tx.data}
        </pre>
        <div className="flex items-center justify-between gap-2">
          Transaction hash <CopyButton text={hash} label="Copy hash" />
        </div>
        <code className="break-all text-xs text-accent">{hash}</code>
      </div>
      <details className="grid min-w-0 gap-3">
        <summary>Unsigned fields</summary>
        <CodeOutput text={unsigned.json} label="Copy fields" />
      </details>
      {!compatible ? (
        <ErrorNote>Network mismatch. Select the file’s network and review again.</ErrorNote>
      ) : !submission ? (
        <p className="text-amber-200">
          Offline review only. Enabling mainnet clears this form. Keep your signed file before switching.
        </p>
      ) : (
        <>
          {status === "accepted" && (
            <p role="status" className="text-emerald-300">
              Submitted to {name}. Check the receipt for execution status.
            </p>
          )}
          {historyNote && <p>{historyNote}</p>}
          {status === "pending" && <p role="status">Checking network and submitting…</p>}
          {status === "mined" && !receipt.result && (
            <p role="status">
              A receipt was previously found for this hash. Check again for the latest status.
            </p>
          )}
          {status === "unknown" && (
            <ErrorNote>
              {submit.error || "Submission was not confirmed. Check the transaction hash before any retry."}
            </ErrorNote>
          )}
          {!status && !receipt.result && (
            <div className="grid gap-3 rounded-xl border border-amber-300/25 bg-amber-300/5 p-4 text-[13px] leading-relaxed">
              <p className="text-amber-200">
                {isProductionChain(chainId)
                  ? "This can move real assets and incur mainnet fees."
                  : "This submits a testnet transaction."}{" "}
                Once sent, it cannot be recalled here.
              </p>
              <p className="break-all">RPC · {endpoint}</p>
              <label className="flex items-start gap-2">
                <input
                  className="mt-1"
                  type="checkbox"
                  checked={consent}
                  disabled={submit.pending || receipt.pending}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                I verified the signer, destination, data, value and fees. Broadcast this exact transaction on{" "}
                {name}.
              </label>
              <Button disabled={!consent || submit.pending || receipt.pending} onClick={send}>
                <Radio /> {submit.pending ? "Submitting…" : "Broadcast on " + name}
              </Button>
              <ErrorNote>{submit.error}</ErrorNote>
            </div>
          )}
          <Button
            variant="outline"
            disabled={receipt.pending || status === "pending"}
            onClick={async () => {
              setConsent(false);
              const result = await receipt.run(() => submission.receipt(hash));
              if (result) setStatus(hash, "mined");
            }}
          >
            {receipt.pending ? "Checking…" : "Check receipt"}
          </Button>
          <ErrorNote>{receipt.error}</ErrorNote>
          {receipt.result === null && (
            <p role="status">No receipt yet. The transaction may be pending or unknown.</p>
          )}
          {status === "unknown" && receipt.result === null && (
            <Button
              variant="outline"
              onClick={() => {
                setConsent(false);
                submit.reset();
                receipt.reset();
                setStatus(hash);
              }}
            >
              Review a possible retry
            </Button>
          )}
          {receipt.result && (
            <p role="status">
              {receipt.result.success ? "Succeeded" : "Reverted"} in block {String(receipt.result.block)}.
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function BroadcastTool({
  initialRaw,
  clearInitial,
}: {
  initialRaw: string;
  clearInitial: () => void;
}) {
  const [raw, setRaw] = useState(initialRaw);
  const inspect = useRequest<SignedReview>();
  const load = useRequest<string>();
  const { offline } = useNetwork();
  function edit(text: string) {
    inspect.reset();
    load.reset();
    setRaw(text);
    clearInitial();
  }

  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          void inspect.run(() => inspectSignedTransaction(raw));
        }}
      >
        <div className="panel-head">
          <h2>Signed transaction</h2>
          <Button variant="ghost" size="sm" type="button" onClick={() => edit("")}>
            <RotateCcw />
            Reset
          </Button>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <p className="leading-relaxed text-muted-foreground">
            Paste signed EIP-1559 HEX or choose a text file up to 4 MiB. Review is local. Keep signed bytes
            private.
          </p>
          <Field label="Signed HEX" value={raw} onChange={edit} placeholder="0x02…" multiline />
          <input
            type="file"
            accept=".hex,.txt,text/plain"
            aria-label="Signed file"
            className="w-full min-w-0 text-xs text-muted-foreground file:mr-3 file:cursor-pointer file:rounded-lg file:border file:border-line file:bg-raised file:px-3 file:py-2 file:text-foreground"
            onChange={async (event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!file) return;
              edit("");
              const contents = await load.run(async () => {
                if (file.size > MAX_SIGNING_FILE_BYTES) throw new Error("Choose a file up to 4 MiB.");
                return file.text().catch(() => {
                  throw new Error("Could not read this file.");
                });
              });
              if (contents) setRaw(contents);
            }}
          />
          <ErrorNote>{load.error || inspect.error}</ErrorNote>
          <Button type="submit" size="lg" disabled={load.pending || inspect.pending}>
            <FileCheck2 /> {inspect.pending ? "Verifying…" : "Review signed transaction"}
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="Broadcast review">
        <div className="panel-head">
          <h2>Broadcast review</h2>
          <Radio size={19} />
        </div>
        <div className="panel-body grid min-w-0 grid-cols-1 gap-3" aria-live="polite">
          {inspect.result ? (
            <SignedDetails key={inspect.result.hash} review={inspect.result} />
          ) : (
            <p className="leading-relaxed text-muted-foreground">
              Check the recovered signer, network, hash and transaction fields before submission.
              {offline
                ? " Mainnet is offline. Submission is unavailable."
                : " Sending requires a separate confirmation."}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
