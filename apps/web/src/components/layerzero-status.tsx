import { useEffect, useRef, useState } from "react";
import { trackLayerZero } from "@txcanvas/sdk";
import { Button } from "@txcanvas/ui/button";
import { type DraftChainId } from "@txcanvas/core";
import { networks } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { ErrorNote, Field, Row, useRequest } from "./common";

const labels: Record<string, string> = {
  PENDING: "No matching message indexed yet",
  INFLIGHT: "In transit",
  CONFIRMING: "Awaiting confirmations",
  DELIVERED: "Message delivered",
  FAILED: "Message failed",
  BLOCKED: "Message blocked",
  PAYLOAD_STORED: "Payload stored",
  APPLICATION_BURNED: "Message burned by the application",
  APPLICATION_SKIPPED: "Message skipped by the application",
};

type Props = { destination: DraftChainId; asset: "ETH" | "USDT0" };

export function LayerZeroStatus({ destination, asset }: Props) {
  const { chainId: source, offline, signal } = useNetwork();
  const [hash, setHash] = useState("");
  const [consent, setConsent] = useState(false);
  const controller = useRef<AbortController | undefined>(undefined);
  const check = useRequest<Awaited<ReturnType<typeof trackLayerZero>>>();
  useEffect(() => () => controller.current?.abort(), []);
  function reset() {
    controller.current?.abort();
    check.reset();
  }
  function lookup() {
    if (offline || !consent || check.pending) return;
    reset();
    const active = new AbortController();
    controller.current = active;
    void check.run(() =>
      trackLayerZero({
        source,
        destination,
        asset,
        hash,
        offline,
        confirmed: consent,
        signal: AbortSignal.any([active.signal, signal]),
      }),
    );
  }
  const report = check.result;
  return (
    <details
      className="min-w-0 rounded-lg border border-line bg-inset p-4"
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          reset();
          setConsent(false);
        }
      }}
    >
      <summary className="cursor-pointer font-medium">Track delivery</summary>
      <div className="mt-4 grid min-w-0 grid-cols-1 gap-4">
        {offline ? (
          <p className="text-[13px] text-muted-foreground">
            To check the message, enable online tools on {networks[source].name}, then select this route
            again. Changing mode clears the form.
          </p>
        ) : (
          <>
            <Field
              label="Source transaction hash"
              value={hash}
              placeholder="0x…"
              onChange={(v) => {
                reset();
                setHash(v);
              }}
            />
            <label className="flex items-start gap-2 text-[13px] leading-relaxed">
              <input
                className="mt-1"
                type="checkbox"
                checked={consent}
                onChange={(e) => {
                  reset();
                  setConsent(e.target.checked);
                }}
              />
              Share this transaction hash with scan.layerzero-api.com for a read-only status check.
            </label>
            <Button type="button" variant="outline" disabled={!consent || check.pending} onClick={lookup}>
              {check.pending ? "Checking…" : "Check message status"}
            </Button>
            <ErrorNote>{check.error}</ErrorNote>
            {report && (
              <div className="grid min-w-0 gap-3 text-[13px]" role="status">
                <h3 className="font-medium text-accent">{labels[report.status] ?? report.status}</h3>
                <dl className="grid grid-cols-1 gap-2">
                  <Row label="Route">
                    {networks[source].short} → {networks[destination].short}
                  </Row>
                  {report.guid && (
                    <Row label="Message GUID">
                      <code>{report.guid}</code>
                    </Row>
                  )}
                  {report.destinationHash && (
                    <Row label="Destination hash">
                      <code>{report.destinationHash}</code>
                    </Row>
                  )}
                </dl>
                <p className="text-amber-200">
                  LayerZero reports message status for this pathway. Confirm the source transfer, recipient
                  and actual balance on {networks[destination].name} before retrying.{" "}
                  {asset === "ETH" && "A delivered message can still require an ETH payout retry."}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </details>
  );
}
