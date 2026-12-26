import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatUnits } from "viem";
import {
  buildCctpBurn,
  buildCctpClaim,
  cctpChains,
  cctpMessenger,
  cctpTransmitter,
  type CctpClaim,
  type DraftChainId,
  type Transaction,
} from "@txcanvas/core";
import { quoteCctpFee, trackCctp } from "@txcanvas/sdk";
import { Button } from "@txcanvas/ui/button";
import { message, networks, rpcUrls } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";

export type DirectRoute = {
  source: DraftChainId;
  destination: DraftChainId;
  receiving: boolean;
  asset?: "ETH" | "USDT0";
};
type Props = {
  route: DirectRoute;
  select: (next: DirectRoute) => void;
  openBuilder: (tx: Transaction) => void;
};
const note = "text-[13px] leading-relaxed text-muted-foreground";
const warning = "rounded-lg bg-amber-300/10 p-4 text-[13px] leading-relaxed text-amber-200";
const control = "h-12 w-full min-w-0 rounded-lg border border-line bg-inset px-3";
const usdc = (amount: bigint) => formatUnits(amount, 6) + " USDC";
const name = (id: DraftChainId) => networks[id].name;
const show = (id: DraftChainId) => name(id) + " · " + id;

// Every network, direction or mode change remounts the form. Also cancel in-flight
// reads when editing in place, even if the next request uses the very same input.
function useCheck<T>() {
  const request = useRequest<T>();
  const { signal } = useNetwork();
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);
  function reset() {
    active.current?.abort();
    request.reset();
  }
  function run(fn: (session: AbortSignal) => Promise<T>) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    return request.run(() => fn(AbortSignal.any([signal, controller.signal])));
  }
  return { ...request, reset, run };
}

export function DirectBridge(props: Props) {
  const { route, select } = props;
  const { chainId } = useNetwork();
  const { receiving, source, destination } = route;
  if (chainId !== (receiving ? destination : source))
    return <ErrorNote>Choose the correct network for this step.</ErrorNote>;
  return (
    <div className="grid min-w-0 gap-4">
      <div role="group" aria-label="Direct USDC steps" className="flex flex-wrap items-center gap-2">
        {[false, true].map((step) => (
          <Button
            type="button"
            key={String(step)}
            size="sm"
            variant={step === receiving ? "default" : "outline"}
            aria-pressed={step === receiving}
            onClick={() => {
              if (step !== receiving) select({ receiving: step, source: destination, destination: source });
            }}
          >
            {step ? "Track & receive" : "Send USDC"}
          </Button>
        ))}
        <span className={note}>Circle CCTP V2 · native USDC only</span>
      </div>
      {receiving ? <Receive {...props} /> : <Send {...props} />}
    </div>
  );
}

function OtherNetwork({ route, select }: Pick<Props, "route" | "select">) {
  const { receiving, source, destination } = route;
  const local = receiving ? destination : source;
  const field = receiving ? "source" : "destination";
  return (
    <label className="grid min-w-0 gap-2 font-medium">
      {receiving ? "Burn network" : "Mint network"}
      <select
        className={control}
        value={route[field]}
        onChange={(e) => select({ ...route, [field]: Number(e.target.value) as DraftChainId })}
      >
        {cctpChains
          .filter((c) => c.chainId !== local)
          .map((c) => (
            <option key={c.chainId} value={c.chainId}>
              {show(c.chainId)}
            </option>
          ))}
      </select>
    </label>
  );
}

function Pair({ source, destination }: DirectRoute) {
  const from = cctpChains.find((c) => c.chainId === source)!;
  const to = cctpChains.find((c) => c.chainId === destination)!;
  return (
    <dl className="grid grid-cols-1 gap-3">
      <Row label="Burn on">{show(source)}</Row>
      <Row label="Source USDC">
        <code className="text-xs">{from.usdc}</code>
      </Row>
      <Row label="Mint on">{show(destination)}</Row>
      <Row label="Target USDC">
        <code className="text-xs">{to.usdc}</code>
      </Row>
      <Row label="Circle domains">
        {from.domain} → {to.domain}
      </Row>
    </dl>
  );
}

function Send({ route, select, openBuilder }: Props) {
  const { source, destination } = route;
  const { offline } = useNetwork();
  const [amount, setAmount] = useState("");
  const [fast, setFast] = useState(false);
  const [maxFee, setMaxFee] = useState("0");
  const [recipient, setRecipient] = useState("");
  const [draft, setDraft] = useState<ReturnType<typeof buildCctpBurn>>();
  const [error, setError] = useState("");
  const [consent, setConsent] = useState(false);
  const quote = useCheck<Awaited<ReturnType<typeof quoteCctpFee>>>();
  function clear() {
    setError("");
    setDraft(undefined);
  }
  function resetRate() {
    clear();
    quote.reset();
    setMaxFee(fast ? "" : "0");
  }
  async function estimate() {
    if (!consent || offline) return;
    clear();
    setMaxFee("");
    const result = await quote.run((signal) =>
      quoteCctpFee({ source, destination, fast, amount, offline, confirmed: consent, signal }),
    );
    if (result) setMaxFee(result.maxFee);
  }
  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          if (quote.pending) return;
          clear();
          try {
            setDraft(buildCctpBurn({ source, destination, amount, recipient, fast, maxFee }));
          } catch (err) {
            setError(message(err));
          }
        }}
      >
        <div className="panel-head">
          <h2>Send from {name(source)}</h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <OtherNetwork route={route} select={select} />
          <Field
            label="Destination recipient"
            value={recipient}
            onChange={(v) => {
              clear();
              setRecipient(v);
            }}
            placeholder="0x…"
          />
          <Field
            label="Burn amount (USDC)"
            value={amount}
            onChange={(v) => {
              resetRate();
              setAmount(v);
            }}
            numeric
            placeholder="0.00"
          />
          <label className="grid min-w-0 gap-2 font-medium">
            Transfer speed
            <select
              className={control}
              value={fast ? "fast" : "standard"}
              onChange={(e) => {
                const next = e.target.value === "fast";
                resetRate();
                setFast(next);
                setMaxFee(next ? "" : "0");
              }}
            >
              <option value="standard">Standard · finalized</option>
              <option value="fast">Fast · confirmed</option>
            </select>
          </label>
          <Field
            label="Maximum fee (USDC)"
            value={maxFee}
            numeric
            placeholder="0.00"
            onChange={(v) => {
              clear();
              quote.reset();
              setMaxFee(v);
            }}
          />
          <p className={note}>
            {fast
              ? "Fast requires a positive cap and can fall back to Standard."
              : "A zero cap permits only fee-free settlement."}{" "}
            Fees come out of the burn amount. Budget gas on both networks separately.
          </p>
          {!offline && (
            <div className="grid gap-3 rounded-lg border border-line p-4">
              <label className="flex items-start gap-2 text-[13px] leading-relaxed">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={consent}
                  onChange={(e) => {
                    setConsent(e.target.checked);
                    if (!e.target.checked) resetRate();
                  }}
                />
                Allow a read-only fee lookup for this route at iris-api.circle.com.
              </label>
              <Button type="button" variant="outline" disabled={!consent || quote.pending} onClick={estimate}>
                {quote.pending ? "Checking fee…" : "Get Circle fee"}
              </Button>
              {quote.result && (
                <p className={note} role="status">
                  {quote.result.bps} bps applied. Recheck before signing.
                </p>
              )}
              <ErrorNote>{quote.error}</ErrorNote>
            </div>
          )}
          <ErrorNote>{error}</ErrorNote>
          <Button size="lg" type="submit" disabled={quote.pending}>
            Preview USDC burn <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="Direct transfer" aria-live="polite">
        <div className="panel-head">
          <h2>
            {name(source)} → {name(destination)}
          </h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <Pair {...route} />
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Spender &amp; burn target">
              <code className="text-xs">{cctpMessenger}</code>
            </Row>
            {draft && (
              <>
                <Row label="Recipient">
                  <code className="text-xs">{draft.recipient}</code>
                </Row>
                <Row label="Burn">{usdc(draft.amount)}</Row>
                <Row label="Fee cap">{usdc(draft.maxFee)}</Row>
                <Row label="Minimum mint">{usdc(draft.amount - draft.maxFee)}</Row>
                <Row label="Finality">
                  {fast ? "Fast" : "Standard"} · {draft.minFinalityThreshold}
                </Row>
              </>
            )}
          </dl>
          <p className={warning}>
            Use native USDC only. Verify the recipient on {name(destination)} before burning. A burn cannot be
            reversed here. Save its transaction hash. Circle must attest the burn before anyone can submit a
            separate mint transaction for the fixed recipient.
          </p>
          {draft && (
            <>
              <p className={note}>
                Check the existing USDC allowance in Assets. If needed, approve exactly {usdc(draft.amount)}{" "}
                and wait for confirmation before preparing the burn.
              </p>
              <Button type="button" variant="outline" onClick={() => openBuilder(draft.approval)}>
                Open exact approval in builder
              </Button>
              <h3 className="font-mono text-sm text-accent">depositForBurn</h3>
              <CodeOutput text={draft.tx.data} label="Copy burn calldata" />
              <Button type="button" onClick={() => openBuilder(draft.tx)}>
                Open burn in builder <ArrowRight />
              </Button>
            </>
          )}
          <p className={note}>
            Already sent? Switch to the destination to check status or paste a message. Switching clears this
            form and starts offline.
          </p>
          <Button type="button" variant="outline" onClick={() => select({ ...route, receiving: true })}>
            Receive on {name(destination)}
          </Button>
        </div>
      </section>
    </div>
  );
}

const statusText = {
  pending: "Waiting for Circle. Confirm the source hash and check again after finality.",
  ready: "Ready to receive. The mint call passed destination simulation at the last check.",
  expired: "This attestation expired. Request a fresh attestation from Circle.",
  claimed: "Already received. The destination has used this message nonce.",
};

function Receive({ route, select, openBuilder }: Props) {
  const { source, destination } = route;
  const { offline } = useNetwork();
  const [hash, setHash] = useState("");
  const [consent, setConsent] = useState(false);
  const [manual, setManual] = useState(offline);
  const [payload, setPayload] = useState("");
  const [attestation, setAttestation] = useState("");
  const [draft, setDraft] = useState<CctpClaim>();
  const [error, setError] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const query = useCheck<Awaited<ReturnType<typeof trackCctp>>>();
  const report = query.result;
  const claim = manual ? draft : report?.status === "ready" ? report.claim : undefined;
  function clear() {
    setError("");
    setReviewed(false);
    setDraft(undefined);
    query.reset();
  }
  function preview() {
    if (query.pending) return;
    clear();
    if (manual) {
      try {
        setDraft(buildCctpClaim({ source, destination, message: payload, attestation }));
      } catch (err) {
        setError(message(err));
      }
    } else if (consent && !offline) {
      void query.run((signal) =>
        trackCctp({
          source,
          destination,
          hash,
          destinationUrl: rpcUrls[destination],
          offline,
          confirmed: consent,
          signal,
        }),
      );
    }
  }
  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          preview();
        }}
      >
        <div className="panel-head">
          <h2>Receive on {name(destination)}</h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <OtherNetwork route={route} select={select} />
          {offline ? (
            <p className={note}>
              Offline mode. Paste the message and attestation from Circle or enable online tools on{" "}
              {name(destination)} to look up a burn hash.
            </p>
          ) : (
            <label className="grid min-w-0 gap-2 font-medium">
              Attestation source
              <select
                className={control}
                value={manual ? "manual" : "circle"}
                onChange={(e) => {
                  clear();
                  setConsent(false);
                  setManual(e.target.value === "manual");
                }}
              >
                <option value="circle">Circle · look up burn hash</option>
                <option value="manual">Paste message and attestation</option>
              </select>
            </label>
          )}
          {manual ? (
            <>
              <Field
                label="CCTP message"
                value={payload}
                placeholder="0x…"
                multiline
                onChange={(v) => {
                  clear();
                  setPayload(v);
                }}
              />
              <Field
                label="Circle attestation"
                value={attestation}
                placeholder="0x…"
                multiline
                onChange={(v) => {
                  clear();
                  setAttestation(v);
                }}
              />
              <p className={note}>
                Use the message and attestation from the same completed transfer. Only direct CCTP V2 burns
                without hooks are supported.
              </p>
            </>
          ) : (
            <>
              <Field
                label="Burn transaction hash"
                value={hash}
                onChange={(v) => {
                  clear();
                  setHash(v);
                }}
                placeholder="0x…"
              />
              <div className="grid gap-2 rounded-lg border border-line p-4 text-[13px] leading-relaxed">
                <p>
                  Circle receives the source domain and transaction hash. The destination RPC receives the
                  nonce, message and attestation for a read-only simulation.
                </p>
                <code className="break-all text-xs">https://iris-api.circle.com</code>
                <code className="break-all text-xs">{rpcUrls[destination]}</code>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={consent}
                    onChange={(e) => {
                      clear();
                      setConsent(e.target.checked);
                    }}
                  />
                  Allow a lookup with Circle and the destination RPC.
                </label>
              </div>
            </>
          )}
          <ErrorNote>{error || query.error}</ErrorNote>
          <Button type="submit" size="lg" disabled={query.pending || (!manual && (!consent || offline))}>
            {manual ? "Preview USDC mint" : query.pending ? "Checking…" : "Check USDC status"}
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="USDC receipt" aria-live="polite">
        <div className="panel-head">
          <h2>
            {name(source)} → {name(destination)}
          </h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <Pair {...route} />
          {report && (
            <p className={report.status === "ready" ? "text-accent" : note} role="status">
              {statusText[report.status]}
            </p>
          )}
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Mint target">
              <code className="text-xs">{cctpTransmitter}</code>
            </Row>
            {claim && (
              <>
                <Row label="Sender">
                  <code className="text-xs">{claim.sender}</code>
                </Row>
                <Row label="Mint recipient">
                  <code className="text-xs">{claim.recipient}</code>
                </Row>
                <Row label="Burn amount">{usdc(claim.amount)}</Row>
                <Row label="Fee charged">{usdc(claim.fee)}</Row>
                <Row label="Mint amount">{usdc(claim.amount - claim.fee)}</Row>
                <Row label="Finality reached">{claim.finalityThresholdExecuted}</Row>
                <Row label="Message nonce">
                  <code className="text-xs">{claim.nonce}</code>
                </Row>
                <Row label="Expiry block">
                  {claim.expirationBlock === 0n
                    ? "None"
                    : String(claim.expirationBlock) + (destination === 42161 ? " (Ethereum)" : "")}
                </Row>
              </>
            )}
          </dl>
          {manual && (
            <p className={warning}>
              Manual preview checks the message format and route only. Signatures, expiry and whether the
              nonce was used are unverified. Simulate on the destination before signing.
            </p>
          )}
          {claim && (
            <>
              <p className={note}>
                The destination contract authenticates the attestation. Anyone can submit this message.
                Confirm that the recipient and amount match your burn before spending gas.
              </p>
              <h3 className="font-mono text-sm text-accent">receiveMessage</h3>
              <CodeOutput text={claim.tx.data} label="Copy mint calldata" />
              <label className="flex items-start gap-2 text-sm leading-relaxed">
                <input
                  className="mt-1"
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => setReviewed(e.target.checked)}
                />
                I checked the burn, destination, mint recipient and amount.
              </label>
              <Button type="button" disabled={!reviewed} onClick={() => openBuilder(claim.tx)}>
                Open mint in builder <ArrowRight />
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
