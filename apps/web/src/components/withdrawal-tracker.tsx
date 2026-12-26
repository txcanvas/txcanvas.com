import { useEffect, useRef, useState } from "react";
import { ArrowRight, RefreshCw, ShieldCheck } from "lucide-react";
import { formatUnits } from "viem";
import {
  BRIDGE_ROUTES,
  isBridgeDepositSource,
  opDeployments,
  type DraftChainId,
  type Transaction,
} from "@txcanvas/core";
import { trackWithdrawal, type WithdrawalReport } from "@txcanvas/sdk";
import { Button } from "@txcanvas/ui/button";
import { networks, rpcUrls } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { downloadText } from "@/lib/download";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";

type Props = {
  initial?: string;
  source: DraftChainId;
  select: (source: DraftChainId) => void;
  openBuilder: (draft: Transaction) => void;
};

const labels = {
  pending: "Awaiting L2 receipt",
  waiting: "Awaiting L1 confirmation",
  "ready-to-prove": "Ready to prove",
  proven: "Proof submitted",
  "ready-to-claim": "Ready to claim",
  claimed: "Already claimed",
  failed: "Withdrawal failed",
} as const;
const note = "text-[13px] leading-relaxed text-muted-foreground";

function waiting(status: WithdrawalReport["status"]) {
  return status === "waiting" || status === "pending" || status === "proven";
}

export function WithdrawalTracker({ initial, source, select, openBuilder }: Props) {
  const parent = useNetwork();
  const { chainId, offline } = parent;
  const [hash, setHash] = useState(initial ?? "");
  const [submitter, setSubmitter] = useState("");
  const [consent, setConsent] = useState(false);
  const [monitor, setMonitor] = useState(false);
  const controller = useRef<AbortController | undefined>(undefined);
  const query = useRequest<{ report: WithdrawalReport; checked: string }>();
  const result = query.result;
  const report = result?.report;
  const action = report?.action;

  useEffect(() => () => controller.current?.abort(), []);
  if (!isBridgeDepositSource(chainId)) return null;
  const routes = Object.values(BRIDGE_ROUTES[chainId]);
  const route = routes.find((entry) => entry.chainId === source);
  if (!route) return <ErrorNote>Choose the Ethereum parent of the withdrawal.</ErrorNote>;
  const standard = route.protocol === "standard";
  const externalProof = standard && !opDeployments[source]?.outputOracle;

  function reset() {
    controller.current?.abort();
    query.reset();
  }

  function refresh() {
    reset();
    if (offline || !consent) return;
    const check = new AbortController();
    controller.current = check;
    const signal = AbortSignal.any([check.signal, parent.signal]);
    const run = async () => {
      if (signal.aborted) return;
      const response = await query.run(async () => {
        const report = await trackWithdrawal({
          parent: chainId,
          source,
          hash,
          proofSubmitter: externalProof ? submitter : undefined,
          parentUrl: parent.endpoint,
          sourceUrl: rpcUrls[source],
          offline,
          confirmed: consent,
          signal,
        });
        return { report, checked: new Date().toUTCString() };
      });
      if (monitor && response && !signal.aborted && waiting(response.report.status)) {
        const stop = () => clearTimeout(timeout);
        const timeout = setTimeout(() => {
          check.signal.removeEventListener("abort", stop);
          void run();
        }, 60_000);
        check.signal.addEventListener("abort", stop, { once: true });
      }
    };
    void run();
  }

  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          refresh();
        }}
      >
        <div className="panel-head">
          <h2>Track a withdrawal</h2>
          <span className={note}>L2 → L1</span>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <label className="grid min-w-0 gap-2 font-medium">
            Withdrawal network
            <select
              className="h-12 min-w-0 rounded-lg border border-line bg-inset px-3"
              value={source}
              onChange={(event) => {
                const selected = routes.find((item) => String(item.chainId) === event.target.value);
                if (selected) {
                  reset();
                  select(selected.chainId);
                }
              }}
            >
              {routes.map((item) => (
                <option key={item.chainId} value={item.chainId}>
                  {item.name} · {item.chainId}
                </option>
              ))}
            </select>
          </label>
          <p className={note}>
            {standard
              ? "Use the original standard bridge withdrawal hash. Proving and claiming are separate L1 transactions."
              : source === 42161
                ? "Use the original direct ArbSys ETH or standard gateway token withdrawal hash. Transferred exits and custom gateways are unsupported."
                : "Use the original direct ArbSys ETH withdrawal hash. The L1 Outbox verifies the proof in the claim transaction."}
          </p>
          {offline ? (
            <div className="grid gap-2 rounded-xl border border-amber-300/30 bg-amber-300/5 p-4 text-sm leading-relaxed text-amber-200">
              <strong>Tracking requires an online connection.</strong>
              <p>
                Open Mainnet in the header, review the Ethereum endpoint and enable online tools. You will
                confirm both RPCs here before any lookup.
              </p>
            </div>
          ) : (
            <>
              <Field
                label="L2 withdrawal transaction hash"
                value={hash}
                placeholder="0x…"
                onChange={(value) => {
                  reset();
                  setHash(value);
                }}
              />
              {externalProof && (
                <details className="grid min-w-0 gap-3 text-sm">
                  <summary className="cursor-pointer text-muted-foreground">Find a specific proof</summary>
                  <div className="mt-3 grid gap-2">
                    <Field
                      label="L1 proof submitter (optional)"
                      value={submitter}
                      placeholder="0x…"
                      onChange={(value) => {
                        reset();
                        setSubmitter(value);
                      }}
                    />
                    <p className={note}>
                      Leave blank to check recent proof submitters. To locate an older proof, enter the
                      address that submitted it on L1.
                    </p>
                  </div>
                </details>
              )}
              <div className="grid gap-3 rounded-xl border border-line bg-inset p-4">
                <p className={note}>
                  The L2 provider receives the hash and proof queries. L1 reads can include public message
                  data, proof nodes and the submitter address. Both providers can see request metadata.
                </p>
                <dl className="grid min-w-0 gap-2 text-xs">
                  <Row label="L2 RPC">
                    <code>{rpcUrls[source]}</code>
                  </Row>
                  <Row label="L1 RPC">
                    <code>{parent.endpoint}</code>
                  </Row>
                </dl>
                <label className="flex items-start gap-2 leading-relaxed">
                  <input
                    type="checkbox"
                    checked={consent}
                    className="mt-1"
                    onChange={(event) => {
                      reset();
                      setConsent(event.target.checked);
                    }}
                  />
                  Allow read-only checks on both networks.
                </label>
                <label className="flex items-start gap-2 leading-relaxed">
                  <input
                    type="checkbox"
                    checked={monitor}
                    className="mt-1"
                    onChange={(event) => {
                      reset();
                      setMonitor(event.target.checked);
                    }}
                  />
                  Refresh every minute while waiting on this screen.
                </label>
              </div>
              <ErrorNote>{query.error}</ErrorNote>
              <Button type="submit" size="lg" disabled={!consent || !hash.trim() || query.pending}>
                <RefreshCw className={query.pending ? "animate-spin" : ""} />
                {query.pending ? "Checking…" : result ? "Refresh status" : "Check status"}
              </Button>
              {query.pending && (
                <Button type="button" variant="outline" onClick={reset}>
                  Cancel check
                </Button>
              )}
            </>
          )}
        </div>
      </form>

      <section className="panel" aria-label="Withdrawal status" aria-live="polite">
        <div className="panel-head">
          <h2>Withdrawal status</h2>
          <ShieldCheck className="size-5 text-accent" />
        </div>
        <div className="panel-body grid min-w-0 grid-cols-1 gap-5">
          <dl className="grid gap-3">
            <Row label="Source">
              {route.name} · {source}
            </Row>
            <Row label="Claim on">
              {networks[chainId].name} · {chainId}
            </Row>
          </dl>
          {!report ? (
            <div className="grid gap-3 rounded-xl border border-line bg-inset p-4">
              <h3 className="font-medium">
                {standard ? "Prove, wait, then claim" : "Wait for confirmation, then claim"}
              </h3>
              <p className={note}>
                {query.pending
                  ? "Checking the source transaction and settlement contracts…"
                  : "Check the original L2 hash again after each L1 transaction. A status lookup never requests a signature or submits a payment."}
              </p>
            </div>
          ) : (
            <>
              <div className="grid gap-2 rounded-xl border border-line bg-inset p-4">
                <h3
                  className={
                    report.status === "failed" ? "font-medium text-amber-200" : "font-medium text-accent"
                  }
                >
                  {labels[report.status]}
                </h3>
                <p className="text-sm leading-relaxed">{report.detail}</p>
                <span className={note}>
                  Checked {result?.checked}
                  {monitor && waiting(report.status) ? " · Refreshing every minute" : ""}
                </span>
              </div>
              <dl className="grid min-w-0 gap-3 text-[13px]">
                {report.amount !== undefined && (
                  <Row label="L1 amount">
                    {formatUnits(report.amount, report.decimals ?? 18)} {report.symbol ?? "ETH"}
                  </Row>
                )}
                {report.sender && (
                  <Row label="Sender">
                    <code>{report.sender}</code>
                  </Row>
                )}
                {report.recipient && (
                  <Row label="Recipient">
                    <code>{report.recipient}</code>
                  </Row>
                )}
                {report.messageHash && (
                  <Row label="Message hash">
                    <code>{report.messageHash}</code>
                  </Row>
                )}
                {report.evidence?.map(({ label, value }, i) => (
                  <Row key={i} label={label}>
                    <code>{value}</code>
                  </Row>
                ))}
                {action && (
                  <Row label="L1 contract">
                    <code>{action.tx.to}</code>
                  </Row>
                )}
              </dl>
              {action && (
                <>
                  <p className="text-[13px] leading-relaxed text-amber-200">
                    Check the recipient, amount, message and contract independently. The L1 call sends zero
                    ETH and costs gas. Refresh status before signing to avoid stale proofs or duplicate
                    submissions.
                  </p>
                  <details className="min-w-0">
                    <summary className="mb-3 cursor-pointer text-sm">L1 calldata</summary>
                    <CodeOutput text={action.tx.data} label="Copy calldata" />
                  </details>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      downloadText(
                        "txcanvas-" + chainId + "-" + action.kind + "-draft.json",
                        JSON.stringify(
                          {
                            chainId,
                            sourceChainId: source,
                            withdrawalHash: hash.trim(),
                            action: action.kind,
                            to: action.tx.to,
                            value: "0x0",
                            data: action.tx.data,
                          },
                          null,
                          2,
                        ),
                      )
                    }
                  >
                    Download L1 draft
                  </Button>
                  <Button type="button" onClick={() => openBuilder(action.tx)}>
                    {action.kind === "prove" ? "Open proof in builder" : "Open claim in builder"}{" "}
                    <ArrowRight />
                  </Button>
                </>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
