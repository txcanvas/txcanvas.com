import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatEther, formatUnits } from "viem";
import { buildOftSend, oftChains, type DraftChainId, type Transaction } from "@txcanvas/core";
import { quoteOft } from "@txcanvas/sdk";
import { Button } from "@txcanvas/ui/button";
import { message, networks } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";
import type { DirectRoute } from "./cctp";

const note = "text-[13px] leading-relaxed text-muted-foreground";
const empty = { recipient: "", refund: "", amount: "", minimum: "", nativeFeeWei: "" };
type Props = {
  destination: DraftChainId;
  select: (route: DirectRoute) => void;
  openBuilder: (tx: Transaction) => void;
};

export function OftTransfer({ destination, select, openBuilder }: Props) {
  const { chainId: source, offline, endpoint, signal } = useNetwork();
  const from = oftChains.find((x) => x.chainId === source)!;
  const to = oftChains.find((x) => x.chainId === destination)!;
  const [input, setInput] = useState(empty);
  const [draft, setDraft] = useState<ReturnType<typeof buildOftSend>>();
  const [error, setError] = useState("");
  const [consent, setConsent] = useState(false);
  const quote = useRequest<{ at: number; minimum: string; nativeFeeWei: string }>();
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);

  function edit(fields: Partial<typeof empty>) {
    active.current?.abort();
    quote.reset();
    setError("");
    setDraft(undefined);
    const manual = "minimum" in fields || "nativeFeeWei" in fields;
    setInput({ ...input, ...(manual ? {} : { minimum: input.amount, nativeFeeWei: "" }), ...fields });
  }
  async function getQuote() {
    if (offline || !consent || quote.pending) return;
    edit({});
    const controller = new AbortController();
    active.current = controller;
    const result = await quote.run(async () => ({
      ...(await quoteOft({
        ...input,
        source,
        destination,
        sourceUrl: endpoint,
        confirmed: consent,
        offline,
        signal: AbortSignal.any([signal, controller.signal]),
      })),
      at: Date.now(),
    }));
    if (result && !controller.signal.aborted && !signal.aborted)
      setInput({ ...input, minimum: result.minimum, nativeFeeWei: result.nativeFeeWei });
  }
  function current() {
    if (quote.result && (Date.now() - quote.result.at > 90_000 || Date.now() < quote.result.at)) {
      edit({});
      setError("This quote is over 90 seconds old or your clock changed. Refresh the fee.");
      return false;
    }
    return true;
  }

  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          if (quote.pending || !current()) return;
          setDraft(undefined);
          setError("");
          try {
            setDraft(buildOftSend({ ...input, source, destination }));
          } catch (err) {
            setError(message(err));
          }
        }}
      >
        <div className="panel-head">
          <h2>Send USDT0</h2>
          <span className={note}>LayerZero OFT</span>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <label className="grid min-w-0 gap-2 font-medium">
            USDT0 destination
            <select
              className="h-12 w-full min-w-0 rounded-lg border border-line bg-inset px-3"
              value={destination}
              onChange={(e) =>
                select({
                  source,
                  destination: Number(e.target.value) as DraftChainId,
                  receiving: false,
                  oft: true,
                })
              }
            >
              {oftChains
                .filter((x) => x.chainId !== source)
                .map((x) => (
                  <option key={x.chainId} value={x.chainId}>
                    {networks[x.chainId].name} · {x.chainId}
                  </option>
                ))}
            </select>
          </label>
          <Field
            label="Destination recipient"
            placeholder="0x…"
            value={input.recipient}
            onChange={(recipient) => edit({ recipient })}
          />
          <Field
            label="Source fee refund address"
            placeholder="0x…"
            value={input.refund}
            onChange={(refund) => edit({ refund })}
          />
          <Field
            label="Send amount (USDT0)"
            numeric
            value={input.amount}
            onChange={(amount) => edit({ amount, minimum: amount, nativeFeeWei: "" })}
          />
          {!offline && (
            <div className="grid gap-3 rounded-lg border border-line p-4 text-[13px]">
              <code className="break-all text-xs">{endpoint}</code>
              <label className="flex items-start gap-2 leading-relaxed">
                <input
                  className="mt-1"
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => {
                    setConsent(e.target.checked);
                    if (!e.target.checked) edit({});
                  }}
                />
                Allow a read-only OFT quote. The source RPC sees the destination, recipient and amount.
              </label>
              <Button type="button" variant="outline" disabled={!consent || quote.pending} onClick={getQuote}>
                {quote.pending ? "Checking…" : "Get OFT quote"}
              </Button>
              <ErrorNote>{quote.error}</ErrorNote>
            </div>
          )}
          <Field
            label="Minimum received (USDT0)"
            numeric
            value={input.minimum}
            onChange={(minimum) => edit({ minimum })}
          />
          <Field
            label="Messaging fee (wei)"
            numeric
            value={input.nativeFeeWei}
            onChange={(nativeFeeWei) => edit({ nativeFeeWei })}
          />
          <p className={note}>
            {quote.result
              ? "Quote applied. Refresh within 90 seconds."
              : "Use a current quote for this exact transfer. Enter at least 99% of the amount as the minimum."}{" "}
            Pay the messaging fee in ETH and budget source gas separately.
          </p>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg" disabled={quote.pending}>
            Preview USDT0 transfer <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="USDT0 transfer" aria-live="polite">
        <div className="panel-head">
          <h2>
            {networks[source].name} → {networks[destination].name}
          </h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Endpoint IDs">
              {from.eid} → {to.eid}
            </Row>
            <Row label="Source token">
              <code className="text-xs">{from.token}</code>
            </Row>
            <Row label="Send contract">
              <code className="text-xs">{from.oft}</code>
            </Row>
            <Row label="Target token">
              <code className="text-xs">{to.token}</code>
            </Row>
            <Row label="Target OFT">
              <code className="text-xs">{to.oft}</code>
            </Row>
            {draft && (
              <>
                <Row label="Recipient">{draft.recipient}</Row>
                <Row label="Refund on source">{draft.refund}</Row>
                <Row label="Send">{formatUnits(draft.amount, 6)} USDT0</Row>
                <Row label="Minimum received">{formatUnits(draft.minimum, 6)} USDT0</Row>
                <Row label="Messaging fee">{formatEther(draft.tx.value)} ETH</Row>
              </>
            )}
          </dl>
          <p className="rounded-lg bg-amber-300/10 p-4 text-[13px] leading-relaxed text-amber-200">
            Verify both USDT0 contracts and control of the recipient and refund addresses. This direct route
            uses the source OFT without a token approval. Delivery happens on the destination network. Save
            the transaction hash and check delivery before retrying.
          </p>
          {draft && (
            <>
              <CodeOutput text={draft.tx.data} label="Copy OFT calldata" />
              <Button
                type="button"
                onClick={() => {
                  if (current()) openBuilder(draft.tx);
                }}
              >
                Open transfer in builder <ArrowRight />
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
