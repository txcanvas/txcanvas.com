import { useState } from "react";
import { formatUnits } from "viem";
import { oftChains, stargateChains, type DraftChainId, type Transaction } from "@txcanvas/core";
import { trackLayerZero, verifyLayerZeroDelivery } from "@txcanvas/sdk";
import { Button } from "@txcanvas/ui/button";
import { networks, rpcUrls } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import type { DirectRoute } from "./cctp";
import { CodeOutput, ErrorNote, Field, Row } from "./common";
import { OftTransfer } from "./oft";
import { useBridgeCheck } from "./use-bridge-check";

type Props = {
  initial?: { hash: string; destinationHash?: string };
  route: DirectRoute;
  asset: "USDT0" | "ETH";
  select: (route: DirectRoute) => void;
  openBuilder: (tx: Transaction) => void;
};
const labels = {
  delivered: "Payment verified",
  executed: "Payment unconfirmed",
  pending: "Waiting for evidence",
  "ready-to-retry": "Retry simulation passed",
};
const note = "text-[13px] text-muted-foreground leading-relaxed";

export function LayerZeroBridge(props: Props) {
  const { route, asset, select } = props;
  const { source, destination, receiving } = route;
  const { chainId } = useNetwork();
  if (chainId !== (receiving ? destination : source))
    return <ErrorNote>Check the selected network.</ErrorNote>;
  return (
    <div className="grid min-w-0 gap-4">
      <div role="group" className="flex flex-wrap items-center gap-2" aria-label={asset + " transfer steps"}>
        {[false, true].map((step) => (
          <Button
            key={String(step)}
            type="button"
            size="sm"
            aria-pressed={step === receiving}
            variant={step === receiving ? "default" : "outline"}
            onClick={() => {
              if (step !== receiving)
                select({ asset, source: destination, destination: source, receiving: step });
            }}
          >
            {step ? "Verify & retry" : "Send " + (asset === "USDT0" && chainId === 1 ? "USDT" : asset)}
          </Button>
        ))}
      </div>
      {receiving ? <Delivery {...props} /> : <OftTransfer {...props} destination={destination} />}
    </div>
  );
}

function Delivery({ initial, asset, route, select, openBuilder }: Props) {
  const { source, destination } = route;
  const { offline } = useNetwork();
  const native = asset === "ETH";
  const [hash, setHash] = useState(initial?.hash ?? "");
  const [target, setTarget] = useState(initial?.destinationHash ?? "");
  const [scan, setScan] = useState(false);
  const [approved, setApproved] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [stale, setStale] = useState(false);
  const query = useBridgeCheck<
    Awaited<ReturnType<typeof verifyLayerZeroDelivery>> & { checkedAt: number; destinationHash?: string }
  >();
  const result = query.result;
  const action = result?.action;
  const symbol = (id: DraftChainId) => (!native && id === 1 ? "USDT" : asset);
  const units = (amount: bigint, id: DraftChainId) => formatUnits(amount, native ? 18 : 6) + " " + symbol(id);
  function clear() {
    query.reset();
    setReviewed(false);
    setStale(false);
  }
  function verify() {
    if (offline || !approved || query.pending) return;
    clear();
    void query.run(async (signal) => {
      let destinationHash = target.trim();
      if (scan && !destinationHash) {
        const report = await trackLayerZero({
          source,
          destination,
          asset,
          hash,
          confirmed: scan,
          offline,
          signal,
        });
        destinationHash = report.destinationHash ?? "";
      }
      const report = await verifyLayerZeroDelivery({
        source,
        destination,
        asset,
        hash,
        destinationHash,
        sourceUrl: rpcUrls[source],
        destinationUrl: rpcUrls[destination],
        offline,
        confirmed: approved,
        signal,
      });
      return { ...report, destinationHash, checkedAt: Date.now() };
    });
  }
  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          verify();
        }}
      >
        <div className="panel-head">
          <h2>Verify {symbol(destination)} arrival</h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <label className="grid min-w-0 gap-2 font-medium">
            Source network
            <select
              className="h-12 w-full min-w-0 rounded-lg border border-line bg-inset px-3"
              value={source}
              onChange={(e) => select({ ...route, source: Number(e.target.value) as DraftChainId })}
            >
              {(native ? stargateChains : oftChains)
                .filter((x) => x.chainId !== destination)
                .map(({ chainId }) => (
                  <option value={chainId} key={chainId}>
                    {networks[chainId].name} · {chainId}
                  </option>
                ))}
            </select>
          </label>
          {offline ? (
            <p className={note}>
              Enable online tools on {networks[destination].name} to verify receipts and check whether a retry
              is available. The destination pays no second bridge amount.
            </p>
          ) : (
            <>
              <Field
                label="Source transaction hash"
                value={hash}
                placeholder="0x…"
                onChange={(v) => {
                  clear();
                  setHash(v);
                  setTarget("");
                  setScan(false);
                  setApproved(false);
                }}
              />
              <Field
                label="Destination or retry hash (optional)"
                value={target}
                placeholder="0x…"
                onChange={(v) => {
                  clear();
                  setTarget(v);
                  setScan(false);
                }}
              />
              <p className={note}>
                A matching destination receipt is required to confirm payment. If a retry reverted, use the
                original source hash
                {native ? " and the original destination hash for a cached ETH payment" : ""}.
              </p>
              {!target.trim() && (
                <label className="flex items-start gap-2 text-[13px] leading-relaxed">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={scan}
                    onChange={(e) => {
                      clear();
                      setScan(e.target.checked);
                    }}
                  />
                  Look up the destination hash by sharing the source hash with scan.layerzero-api.com.
                </label>
              )}
              <div className="grid gap-2 rounded-lg border border-line p-4 text-[13px] leading-relaxed">
                <p>
                  Both RPCs receive receipt and contract queries. The destination may also receive a retry
                  simulation. No wallet request.
                </p>
                <code className="break-all text-xs">{rpcUrls[source]}</code>
                <code className="break-all text-xs">{rpcUrls[destination]}</code>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={approved}
                    onChange={(e) => {
                      clear();
                      setApproved(e.target.checked);
                    }}
                  />
                  Allow read-only checks on both networks.
                </label>
              </div>
              <ErrorNote>{query.error}</ErrorNote>
              <Button type="submit" disabled={!approved || query.pending}>
                {query.pending ? "Verifying…" : "Verify payment"}
              </Button>
            </>
          )}
        </div>
      </form>
      <section className="panel" aria-label="Delivery evidence" aria-live="polite">
        <div className="panel-head">
          <h2>
            {networks[source].name} → {networks[destination].name}
          </h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          {result ? (
            <>
              <div role="status" className="grid gap-2">
                <h3 className={result.status === "delivered" ? "text-accent" : "text-amber-200"}>
                  {labels[result.status]}
                </h3>
                <p className={note}>{result.detail}</p>
              </div>
              <dl className="grid min-w-0 grid-cols-1 gap-3">
                {result.sender && <Row label="From">{result.sender}</Row>}
                {result.recipient && <Row label="Recipient">{result.recipient}</Row>}
                {result.amount !== undefined && <Row label="Sent">{units(result.amount, source)}</Row>}
                {result.received !== undefined && (
                  <Row label={result.status === "delivered" ? "Paid" : "Expected"}>
                    {units(result.received, destination)}
                  </Row>
                )}
                {result.guid && <Row label="Message GUID">{result.guid}</Row>}
                {result.nonce !== undefined && <Row label="Nonce">{String(result.nonce)}</Row>}
                {result.destinationHash && <Row label="Destination hash">{result.destinationHash}</Row>}
              </dl>
              {result.status === "delivered" && (
                <p className={note}>
                  The receipt records payment at execution. Check finality before relying on the transfer. The
                  current balance may have changed.
                </p>
              )}
              {action && (
                <>
                  <div className="grid gap-2 rounded-lg bg-amber-300/10 p-4 text-[13px] leading-relaxed text-amber-200">
                    <h3 className="font-semibold">
                      {action.kind === "lzReceive" ? "Execute verified message" : "Retry cached ETH payout"}
                    </h3>
                    <p>
                      Use {networks[destination].name} for this call. Only destination gas is required.
                      Another relayer may complete delivery first. Check the resulting receipt before taking
                      further action.
                    </p>
                  </div>
                  <dl className="grid min-w-0 grid-cols-1 gap-3">
                    <Row label="Function">{action.kind}</Row>
                    <Row label="Contract">{action.tx.to}</Row>
                    <Row label="Value">0 ETH</Row>
                  </dl>
                  <CodeOutput text={action.tx.data} label="Copy retry calldata" />
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={reviewed}
                      onChange={(e) => setReviewed(e.target.checked)}
                    />
                    I checked the original recipient, amount and destination retry contract.
                  </label>
                  <Button
                    type="button"
                    disabled={!reviewed}
                    onClick={() => {
                      const age = Date.now() - result.checkedAt;
                      if (age < 0 || age > 90000) {
                        clear();
                        setStale(true);
                        return;
                      }
                      openBuilder(action.tx);
                    }}
                  >
                    Open retry in builder
                  </Button>
                </>
              )}
            </>
          ) : (
            <p className={note}>
              Check the original send and the destination payout together. Message delivery alone cannot
              establish payment. A retry uses the original transfer details. Do not send the funds again.
            </p>
          )}
          <ErrorNote>{stale ? "The last check expired. Verify payment again." : undefined}</ErrorNote>
        </div>
      </section>
    </div>
  );
}
