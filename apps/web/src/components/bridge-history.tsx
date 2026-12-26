import { useState } from "react";
import { ArrowRight, History, Radio, ArrowUpRight } from "lucide-react";
import { formatUnits } from "viem";
import {
  chainRegistry,
  historyRoutes,
  historyLimit,
  isBridgeDepositSource,
  transferKey,
  type BridgeKind,
  type BridgeTransfer,
  type DraftChainId,
  type HistoryRoute,
} from "@txcanvas/core";
import type { TransferStatus } from "@txcanvas/sdk";
import { Button } from "@txcanvas/ui/button";
import { message, networks, rpcUrls, shorten } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CopyButton, ErrorNote, Field } from "./common";
import { maxTrackers, useBridgeHistory } from "./use-bridge-history";

const note = "text-[13px] leading-relaxed text-muted-foreground";
const control = "h-11 w-full min-w-0 rounded-lg border border-line bg-inset px-3";
const kinds = {
  standard: "Standard Bridge",
  arbitrum: "Arbitrum Bridge",
  ETH: "ETH · Stargate",
  USDC: "USDC · Circle",
  USDT0: "USDT0 · LayerZero",
} satisfies Record<BridgeKind, string>;
const statusText = {
  pending: "Awaiting receipt",
  waiting: "Awaiting confirmation",
  proven: "Proof submitted",
  delivered: "Delivery verified",
  executed: "Payment unverified",
  failed: "Execution failed",
  "ready-to-claim": "Ready to claim",
  "ready-to-retry": "Review retry",
  "ready-to-prove": "Ready to prove",
  claimed: "Claimed on L1",
  ready: "Ready to mint",
  expired: "Attestation expired",
} satisfies Record<TransferStatus["status"], string>;
type Entry = ReturnType<typeof useBridgeHistory>["entries"][number];

function Status({ entry }: { entry: Entry }) {
  const { report, activity, error } = entry;
  return (
    <span
      className={
        report?.status === "delivered"
          ? "text-emerald-300"
          : error || report?.status === "failed"
            ? "text-amber-200"
            : "text-accent"
      }
    >
      {error ? "Check failed" : report ? statusText[report.status] : activity ? "Checking…" : "Unchecked"}
    </span>
  );
}

function revealDetails() {
  if (window.matchMedia("(max-width: 760px)").matches)
    window.requestAnimationFrame(() =>
      document.getElementById("transfer-details")?.scrollIntoView({ block: "start" }),
    );
}

function AddTransfer() {
  const { chainId } = useNetwork();
  const history = useBridgeHistory();
  const [route, setRoute] = useState<HistoryRoute>(
    () => historyRoutes.find((r) => r.destination === chainId) ?? historyRoutes[0]!,
  );
  const [hash, setHash] = useState("");
  const [error, setError] = useState("");
  const choices = historyRoutes.filter((r) => r.kind === route.kind);
  const destinations = choices.filter((r) => r.source === route.source);
  return (
    <form
      className="grid min-w-0 gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        try {
          history.save({ ...route, hash, addedAt: Date.now() });
          setError("");
          setHash("");
          revealDetails();
        } catch (err) {
          setError(message(err));
        }
      }}
    >
      <h3 className="font-medium">Add an existing transfer</h3>
      <label>
        Bridge protocol
        <select
          className={control}
          value={route.kind}
          onChange={(event) => {
            const routes = historyRoutes.filter((r) => r.kind === event.target.value);
            setRoute(routes.find((r) => r.destination === chainId) ?? routes[0]!);
          }}
        >
          {Object.entries(kinds).map(([kind, name]) => (
            <option key={kind} value={kind}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid min-w-0 grid-cols-2 gap-2 max-[410px]:grid-cols-1">
        <label className="min-w-0">
          Source network
          <select
            className={control}
            value={route.source}
            onChange={(event) => {
              const routes = choices.filter((r) => r.source === Number(event.target.value));
              setRoute(routes.find((r) => r.destination === route.destination) ?? routes[0]!);
            }}
          >
            {[...new Set(choices.map((r) => r.source))].map((id) => (
              <option key={id} value={id}>
                {networks[id].name}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          Destination network
          <select
            className={control}
            value={route.destination}
            onChange={(event) =>
              setRoute(destinations.find((r) => r.destination === Number(event.target.value))!)
            }
          >
            {destinations.map((r) => (
              <option key={r.destination} value={r.destination}>
                {networks[r.destination].name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Field
        label="Source transaction hash"
        value={hash}
        onChange={(v) => {
          setHash(v);
          setError("");
        }}
        placeholder="0x…"
        paste
      />
      <ErrorNote>{error}</ErrorNote>
      <Button variant="outline" type="submit" disabled={!hash.trim()}>
        Add transfer
      </Button>
    </form>
  );
}

function Hash({ id, hash }: { id: DraftChainId; hash: string }) {
  const explorer = chainRegistry[id].blockExplorers.default;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1">
      <code className="break-all text-xs">{hash}</code>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <a
          className="flex items-center text-xs text-accent"
          href={explorer.url + "/tx/" + hash}
          target="_blank"
          rel="noreferrer"
        >
          View on {explorer.name} <ArrowUpRight size={14} />
        </a>
        <CopyButton text={hash} label="Copy hash" />
      </div>
    </div>
  );
}

type Props = { switchNetwork: (id: DraftChainId) => void; review: (transfer: BridgeTransfer) => void };
function Details({ entry, switchNetwork, review }: Props & { entry: Entry }) {
  const { chainId, offline } = useNetwork();
  const history = useBridgeHistory();
  const { transfer, report, activity, checked } = entry;
  const { source, destination, kind, hash } = transfer;
  const key = transferKey(transfer);
  const withdrawal = isBridgeDepositSource(destination) && (kind === "standard" || kind === "arbitrum");
  const direct = kind !== "standard" && kind !== "arbitrum";
  const [target, setTarget] = useState<string>(transfer.destinationHash ?? "");
  const [consent, setConsent] = useState(false);
  const [scan, setScan] = useState(false);
  const [background, setBackground] = useState(false);
  const [error, setError] = useState("");
  const changed = target.trim() !== (transfer.destinationHash ?? "");
  const limit = history.entries.filter((e) => e.activity).length >= maxTrackers;
  const destinationHash = report?.destinationHash ?? transfer.destinationHash;
  function start(auto: boolean) {
    if (changed) return;
    history.check(transfer, consent, auto, scan, background);
    setBackground(false);
    setConsent(false);
    setScan(false);
  }
  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight">{kinds[kind]}</h2>
        <Button variant="outline" size="sm" onClick={() => history.remove(key)}>
          Remove transfer
        </Button>
      </div>
      <section className="grid min-w-0 gap-2 rounded-xl border border-line bg-inset p-4" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
          <Status entry={entry} />
          {activity === "tracking" && (
            <span className="flex items-center gap-1 text-xs">
              <Radio size={15} />
              Tracking
            </span>
          )}
        </div>
        {checked && <p className={note}>Last check · {new Date(checked).toLocaleString("en-GB")}</p>}
        {report && (
          <>
            <p className="break-words text-sm">{report.detail}</p>
            {report.amount !== undefined && report.symbol && (
              <p className="break-all font-mono">
                {report.status === "delivered" ? "Received" : "Transfer"} ·{" "}
                {formatUnits(report.amount, report.decimals ?? 18)} {report.symbol}
              </p>
            )}
            {report.recipient && <p className={note + " break-all"}>Recipient · {report.recipient}</p>}
            {report.status === "delivered" && (
              <p className={note}>
                Based on the checked receipts. Confirm finality before relying on the payment.
              </p>
            )}
            {report.status === "claimed" && (
              <p className={note}>L1 claim state alone does not verify recipient payment.</p>
            )}
          </>
        )}
        <ErrorNote>{entry.error}</ErrorNote>
      </section>
      <dl className="grid min-w-0 gap-2">
        <dt className={note}>From · {networks[source].name}</dt>
        <dd className="min-w-0">
          <Hash id={source} hash={hash} />
        </dd>
        <dt className={note}>To · {networks[destination].name}</dt>
        <dd className="min-w-0">
          {destinationHash ? <Hash id={destination} hash={destinationHash} /> : "No receipt linked"}
        </dd>
      </dl>
      {!activity && (
        <details className="grid min-w-0 gap-3">
          <summary>
            {transfer.destinationHash ? "Change linked receipt" : "Link a destination receipt"}
          </summary>
          <p className={note}>
            {withdrawal
              ? "If automatic discovery misses a withdrawal, link its L1 finalization or replay here. Clear the field to resume discovery."
              : "Supply a destination or retry hash if discovery misses the payment. A linked hash still requires verification."}
          </p>
          <Field
            label="Destination transaction hash"
            value={target}
            onChange={(v) => {
              setTarget(v);
              setConsent(false);
              setError("");
            }}
            placeholder="0x…"
            paste
          />
          <ErrorNote>{error}</ErrorNote>
          <Button
            size="sm"
            variant="outline"
            disabled={!changed}
            onClick={() => {
              try {
                history.save({ ...transfer, destinationHash: target.trim() }, true);
                setError("");
              } catch (e) {
                setError(message(e));
              }
            }}
          >
            {target.trim() ? "Save receipt" : "Unlink receipt"}
          </Button>
        </details>
      )}
      {activity ? (
        <div className="grid gap-2">
          <Button variant="outline" onClick={() => history.stop(key)}>
            {activity === "tracking" ? "Stop tracking" : "Cancel check"}
          </Button>
          <p className={note}>
            {activity === "tracking"
              ? entry.background
                ? "Checks every 60 seconds, including while hidden if the browser permits."
                : "Checks every 60 seconds while this tab is visible."
              : "Checking receipts…"}{" "}
            {entry.scan && "LayerZero Scan enabled."}
          </p>
        </div>
      ) : chainId !== destination ? (
        <div className="grid gap-2">
          <p className={note}>
            Switch to the destination to check this transfer. Changing networks stops all tracking and clears
            transaction forms.
          </p>
          <Button onClick={() => switchNetwork(destination)}>Switch to {networks[destination].short}</Button>
        </div>
      ) : offline ? (
        <p className={note}>
          Enable online tools for {networks[destination].name} in the network menu to check delivery.
        </p>
      ) : (
        <>
          <div className={"grid min-w-0 gap-2 " + note}>
            <code className="break-all text-xs">
              {rpcUrls[source]}
              <br />
              {rpcUrls[destination]}
            </code>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Allow receipt checks on both networks. Providers receive hashes, addresses, log filters and
              historical state, proof or simulation queries. Missing destination hashes are looked up
              automatically.
              {kind === "USDC" && " Circle also receives the source domain and burn hash."}
            </label>
            {(kind === "ETH" || kind === "USDT0") && (
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={scan}
                  onChange={(e) => setScan(e.target.checked)}
                />
                Also share the source hash with LayerZero Scan for discovery.
              </label>
            )}
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={background}
                onChange={(e) => setBackground(e.target.checked)}
              />
              Allow auto-tracking while this tab is hidden. The browser may delay checks.
            </label>
            <p>
              {changed
                ? "Save or undo the receipt change first."
                : limit
                  ? "Stop a running check to start another."
                  : "Auto-tracking checks now and every 60 seconds across tools. Keep this tab open. Stops on network or mode changes, completion, 3 consecutive errors or 120 checks. No automatic transactions."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!consent || changed || limit} onClick={() => start(false)}>
              Check now
            </Button>
            <Button disabled={!consent || changed || limit} onClick={() => start(true)}>
              Start auto-tracking
            </Button>
          </div>
        </>
      )}
      {chainId === destination && !offline && (withdrawal || direct) && (
        <Button
          variant="outline"
          disabled={changed}
          onClick={() => {
            history.stop(key);
            review({ ...transfer, destinationHash });
          }}
        >
          {withdrawal
            ? "Open Track & claim"
            : kind === "USDC"
              ? "Open Track & receive"
              : "Open Verify & retry"}{" "}
          <ArrowRight size={16} />
        </Button>
      )}
    </div>
  );
}

export function BridgeHistory(props: Props) {
  const history = useBridgeHistory();
  const [confirm, setConfirm] = useState(false);
  const { entries, remember, warning } = history;
  const selected = entries.find((e) => transferKey(e.transfer) === history.selected) ?? entries[0];
  return (
    <div className="workspace mt-0 items-start">
      <section className="panel panel-body grid min-w-0 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <History size={20} />
            Bridge history · {entries.length}
          </h2>
          {!!(entries.length || warning || remember) && (
            <Button variant="outline" size="sm" onClick={() => setConfirm(!confirm)}>
              {confirm ? "Cancel" : "Clear history"}
            </Button>
          )}
        </div>
        {confirm && (
          <Button
            onClick={() => {
              history.clear();
              setConfirm(false);
            }}
          >
            Delete all records and stop tracking
          </Button>
        )}
        <p className={note}>
          Keeps the last {historyLimit} transfers in this tab, including recognized bridge sends submitted
          here.
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={remember} onChange={(e) => history.toggle(e.target.checked)} />
          Remember on this device
        </label>
        <p className={note}>
          Saves routes, dates and hashes, including verified destination hashes. Anyone with browser access
          can see them. Turn off to erase saved history. Results and permissions expire on reload.
        </p>
        <ErrorNote>{warning}</ErrorNote>
        <div className="grid min-w-0 gap-2 rounded-xl border border-line bg-inset p-3">
          <h3 className="font-medium">Delivery alerts</h3>
          <p className={note}>
            An in-app alert appears once per transfer after a verified payment. Optional browser notifications
            hide amounts, addresses and hashes. They only work while this tab is open.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="justify-self-start whitespace-normal h-auto py-2"
            disabled={history.alerts.pending}
            onClick={() => {
              if (history.alerts.enabled) history.alerts.disable();
              else void history.alerts.enable();
            }}
          >
            {history.alerts.enabled
              ? "Turn off browser notifications"
              : history.alerts.pending
                ? "Waiting for permission…"
                : "Enable browser notifications"}
          </Button>
          {history.alerts.note && (
            <p role="status" className={note}>
              {history.alerts.note}
            </p>
          )}
        </div>
        {entries.length > 0 && (
          <div className="grid max-h-72 min-w-0 gap-2 overflow-y-auto" aria-label="Transfers" role="group">
            {entries.map((e) => {
              const t = e.transfer,
                k = transferKey(t);
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={e === selected}
                  className="grid min-w-0 gap-1 rounded-xl border border-line bg-inset p-3 text-left hover:border-accent aria-pressed:border-primary aria-pressed:bg-primary/10"
                  onClick={() => {
                    history.setSelected(k);
                    revealDetails();
                  }}
                >
                  <span className="flex flex-wrap justify-between gap-1">
                    <span>
                      {networks[t.source].short} → {networks[t.destination].short}
                    </span>
                    <Status entry={e} />
                  </span>
                  <span className={"flex flex-wrap items-center gap-x-3 " + note}>
                    {e.activity && <Radio size={14} />} {kinds[t.kind]} · {shorten(t.hash)} ·{" "}
                    {new Date(t.addedAt).toLocaleString("en-GB")}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <AddTransfer />
      </section>
      <section id="transfer-details" className="panel panel-body min-w-0 scroll-mt-4">
        {selected ? (
          <Details
            key={transferKey(selected.transfer) + (selected.transfer.destinationHash ?? "")}
            entry={selected}
            {...props}
          />
        ) : (
          <div className="grid justify-items-center gap-3 py-10 text-center">
            <History className="text-accent" size={32} />
            <h2 className="text-xl font-semibold tracking-tight">No transfers yet</h2>
            <p className={note}>
              Add a source transaction hash or broadcast a supported bridge transfer. Checking delivery is
              optional.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
