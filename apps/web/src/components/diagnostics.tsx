import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { formatEther, toHex } from "viem";
import type { Transaction } from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { shorten } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { ErrorNote, useRequest } from "./common";

type Props = { tx: Transaction; sender?: string };

export function Diagnostics({ tx, sender }: Props) {
  const [open, setOpen] = useState(false);
  const { name } = useNetwork();
  return (
    <div className="min-w-0 border-t border-line/75 pt-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between gap-2 font-medium text-accent hover:text-white"
      >
        Asset changes
        <ChevronDown className={open ? "size-4 rotate-180" : "size-4"} />
      </button>
      {open && (
        <Inspection key={`${name}:${sender}:${tx.to}:${tx.value}:${tx.data}`} tx={tx} sender={sender} />
      )}
    </div>
  );
}

function Inspection({ tx, sender }: Props) {
  const { rpc, name } = useNetwork();
  const request = useRequest<Awaited<ReturnType<typeof rpc.diagnose>>>();
  const report = request.result;
  if (!sender) {
    return (
      <p className="mt-3 text-[13px] text-muted-foreground">
        Enter a sender in Simulation settings or connect a wallet to compare balances.
      </p>
    );
  }
  return (
    <div className="mt-3 grid min-w-0 gap-3 text-[13px]">
      <p className="leading-relaxed text-muted-foreground">
        Send the draft and sender to the {name} RPC to compare balances before and after one simulated call.
        Changes exclude gas fees. Only the accounts listed below are checked.
      </p>
      <Button
        variant="outline"
        type="button"
        disabled={request.pending}
        onClick={() => request.run(() => rpc.diagnose(tx, sender))}
      >
        {request.pending ? "Checking…" : "Run diagnostics"}
      </Button>
      <ErrorNote>{request.error}</ErrorNote>
      {report && (
        <div className="grid min-w-0 gap-2" aria-live="polite">
          <div className="flex flex-wrap justify-between gap-1 font-medium">
            <span>{report.failed ? "Execution failed" : "Execution completed"}</span>
            <span>{report.gasUsed.toLocaleString("en-US")} gas used</span>
          </div>
          <ErrorNote>{report.reason}</ErrorNote>
          {report.method && (
            <>
              <p className="break-all leading-relaxed text-muted-foreground">
                ERC-20 {report.method} interpretation · token base units at {tx.to}
              </p>
              {!report.failed && report.tokenResult !== true && (
                <ErrorNote>
                  {report.tokenResult === false
                    ? "The token returned false."
                    : "The call did not return a standard ERC-20 boolean."}
                </ErrorNote>
              )}
            </>
          )}
          {report.changes.map(({ kind, address, spender, before, after, delta, tokenId }) => {
            const display = (amount: bigint | null) => {
              if (amount === null) return "Unavailable";
              if (kind === "Operator") return amount === 1n ? "Approved" : "Not approved";
              if (kind === "NFT owner") return toHex(amount, { size: 20 });
              return kind === "ETH" ? formatEther(amount) : amount.toString();
            };
            const stateChange = kind === "NFT owner" || kind === "Operator";
            return (
              <details className="min-w-0 border-t border-line/75 pt-2" key={kind + address}>
                <summary className="break-all">
                  {kind} {shorten(address)}
                  {spender && " → " + shorten(spender)}
                  {tokenId && " #" + tokenId}
                  <span className="ml-2 font-mono text-blue-200">
                    {stateChange
                      ? shorten(display(before)) + " → " + shorten(display(after))
                      : (delta !== null && delta > 0n ? "+" : "") + display(delta)}
                  </span>
                </summary>
                <div className="mt-2 grid gap-1 break-all font-mono text-xs text-muted-foreground">
                  <span>{address}</span>
                  {spender && <span>Spender {spender}</span>}
                  <span>Before {display(before)}</span>
                  <span>After {display(after)}</span>
                </div>
              </details>
            );
          })}
          {report.events.length > 0 && (
            <div className="grid gap-2">
              <h4 className="mt-2 font-medium">Simulated events</h4>
              {report.events.map((log, i) => (
                <details key={i} className="min-w-0 rounded-lg border border-line p-3">
                  <summary>
                    {log.type} · {shorten(log.contract)}
                  </summary>
                  <div className="mt-2 grid gap-1 break-all font-mono text-xs">
                    <span>Contract {log.contract}</span>
                    {Object.entries(log.values).map(([key, value]) => (
                      <span key={key}>
                        {key} {value}
                      </span>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          )}
          {report.skipped > 0 && <p>{report.skipped} unrecognized or excess logs omitted.</p>}
          <p className="leading-relaxed text-muted-foreground">
            Simulated events are unverified contract claims. Balances may be misleading and other effects may
            be missed.
          </p>
        </div>
      )}
    </div>
  );
}
