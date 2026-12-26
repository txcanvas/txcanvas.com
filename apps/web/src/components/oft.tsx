import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatEther, formatUnits } from "viem";
import {
  buildOftSend,
  buildStargateSend,
  stargateChains,
  oftChains,
  type DraftChainId,
  type Transaction,
} from "@txcanvas/core";
import { quoteOft, quoteStargate } from "@txcanvas/sdk";
import { Button } from "@txcanvas/ui/button";
import { message, networks } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";
import { LayerZeroStatus } from "./layerzero-status";
import type { DirectRoute } from "./cctp";

const note = "text-[13px] leading-relaxed text-muted-foreground";
const empty = { recipient: "", refund: "", amount: "", minimum: "", nativeFeeWei: "" };
type Props = {
  asset: "USDT0" | "ETH";
  destination: DraftChainId;
  select: (route: DirectRoute) => void;
  openBuilder: (tx: Transaction) => void;
};

export function OftTransfer({ asset, destination, select, openBuilder }: Props) {
  const native = asset === "ETH";
  const chains = native ? stargateChains : oftChains;
  const quoteTransfer = native ? quoteStargate : quoteOft;
  const build = native ? buildStargateSend : buildOftSend;
  const decimals = native ? 18 : 6;
  const { chainId: source, offline, endpoint, signal } = useNetwork();
  const sendSymbol = !native && source === 1 ? "USDT" : asset;
  const receiveSymbol = !native && destination === 1 ? "USDT" : asset;
  const from = chains.find((x) => x.chainId === source)!;
  const to = chains.find((x) => x.chainId === destination)!;
  const [input, setInput] = useState(empty);
  const [draft, setDraft] = useState<ReturnType<typeof build>>();
  const approval = draft && "approval" in draft ? draft.approval : undefined;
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
    const manual = ("minimum" in fields && !quote.result) || "nativeFeeWei" in fields;
    setInput({ ...input, ...(manual ? {} : { minimum: input.amount, nativeFeeWei: "" }), ...fields });
  }
  async function getQuote() {
    if (offline || !consent || quote.pending) return;
    edit({});
    const controller = new AbortController();
    active.current = controller;
    const result = await quote.run(async () => ({
      ...(await quoteTransfer({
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
            setDraft(build({ ...input, source, destination }));
          } catch (err) {
            setError(message(err));
          }
        }}
      >
        <div className="panel-head">
          <h2>Send {sendSymbol}</h2>
          <span className={note}>{native ? "Stargate V2 · Taxi" : "LayerZero OFT"}</span>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <label className="grid min-w-0 gap-2 font-medium">
            {asset} destination
            <select
              className="h-12 w-full min-w-0 rounded-lg border border-line bg-inset px-3"
              value={destination}
              onChange={(e) =>
                select({
                  source,
                  destination: Number(e.target.value) as DraftChainId,
                  receiving: false,
                  asset,
                })
              }
            >
              {chains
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
            label={"Send amount (" + sendSymbol + ")"}
            numeric
            value={input.amount}
            onChange={(amount) => edit({ amount, minimum: amount, nativeFeeWei: "" })}
          />
          {native && (
            <p className={note}>
              Send native ETH directly to {networks[destination].name}. Enter multiples of 0.000001 ETH. The
              source transaction also pays a messaging fee.
            </p>
          )}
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
                Allow a read-only {native ? "Stargate" : "OFT"} quote. The source RPC sees the destination,
                recipient and amount.
              </label>
              <Button type="button" variant="outline" disabled={!consent || quote.pending} onClick={getQuote}>
                {quote.pending ? "Checking…" : native ? "Get Stargate quote" : "Get OFT quote"}
              </Button>
              <ErrorNote>{quote.error}</ErrorNote>
            </div>
          )}
          <Field
            label={"Minimum received (" + receiveSymbol + ")"}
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
            {native
              ? "The minimum includes any pool fee or reward. Verify the route and fee again before signing."
              : "Pay the messaging fee in ETH and budget source gas separately."}
          </p>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg" disabled={quote.pending}>
            Preview {sendSymbol} transfer <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label={sendSymbol + " transfer"} aria-live="polite">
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
            {"pool" in from && "pool" in to ? (
              <>
                <Row label="Source pool">
                  <code className="text-xs">{from.pool}</code>
                </Row>
                <Row label="Target pool">
                  <code className="text-xs">{to.pool}</code>
                </Row>
                <Row label="Delivery">Native ETH · Taxi</Row>
              </>
            ) : "oft" in from && "oft" in to ? (
              <>
                <Row label="Delivery">
                  {sendSymbol} → {receiveSymbol}
                </Row>
                <Row label="Source token">
                  <code className="text-xs">{from.token}</code>
                </Row>
                <Row label={source === 1 ? "USDT adapter and spender" : "Send contract"}>
                  <code className="text-xs">{from.oft}</code>
                </Row>
                <Row label="Target token">
                  <code className="text-xs">{to.token}</code>
                </Row>
                <Row label={destination === 1 ? "Ethereum USDT adapter" : "Target OFT"}>
                  <code className="text-xs">{to.oft}</code>
                </Row>
              </>
            ) : null}
            {draft && (
              <>
                <Row label="Recipient">{draft.recipient}</Row>
                <Row label="Refund on source">{draft.refund}</Row>
                <Row label="Send">
                  {formatUnits(draft.amount, decimals)} {sendSymbol}
                </Row>
                <Row label="Minimum received">
                  {formatUnits(draft.minimum, decimals)} {receiveSymbol}
                </Row>
                {native && quote.result && draft.minimum !== draft.amount && (
                  <Row label={draft.minimum < draft.amount ? "Quoted pool fee" : "Quoted reward"}>
                    {formatEther(
                      draft.minimum < draft.amount
                        ? draft.amount - draft.minimum
                        : draft.minimum - draft.amount,
                    )}{" "}
                    ETH
                  </Row>
                )}
                <Row label="Messaging fee">{formatEther(draft.nativeFeeWei)} ETH</Row>
                {native && (
                  <Row label="Value before gas">
                    <span className="text-accent">{formatEther(draft.tx.value)} ETH</span>
                  </Row>
                )}
              </>
            )}
          </dl>
          <p className="rounded-lg bg-amber-300/10 p-4 text-[13px] leading-relaxed text-amber-200">
            {native
              ? "Verify that the destination recipient can accept native ETH and the source refund address is yours. No token approval or wrapping is required. A contract rejecting ETH may require a delivery retry."
              : source === 1
                ? "The Ethereum adapter locks USDT and mints USDT0 on the destination. Check your allowance in Assets. Revoke an existing allowance before replacing it. Confirm the exact approval if needed, then refresh the quote before sending."
                : destination === 1
                  ? "The source OFT burns USDT0 and the Ethereum adapter releases USDT to the recipient. No token approval is required."
                  : "Verify both USDT0 contracts and control of the recipient and refund addresses. This direct route uses the source OFT without a token approval."}{" "}
            Save the source hash and check destination delivery before retrying.
          </p>
          {draft && (
            <>
              {native && (
                <p className={note}>
                  The transaction value includes the ETH transfer and messaging fee. Set source gas separately
                  in Builder.
                </p>
              )}
              {approval && (
                <div className="grid min-w-0 gap-3 rounded-lg border border-line p-4">
                  <h3>Approve {formatUnits(draft.amount, decimals)} USDT if needed</h3>
                  <p className={note}>
                    This separate transaction authorizes the adapter to spend the exact amount. It does not
                    send the transfer.
                  </p>
                  <CodeOutput text={approval.data} label="Copy USDT approval calldata" />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      if (current()) openBuilder(approval);
                    }}
                  >
                    Open exact approval in builder <ArrowRight />
                  </Button>
                </div>
              )}
              <CodeOutput
                text={draft.tx.data}
                label={native ? "Copy Stargate calldata" : "Copy OFT calldata"}
              />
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
          <LayerZeroStatus destination={destination} asset={asset} />
          <Button
            type="button"
            variant="outline"
            onClick={() => select({ source, destination, asset, receiving: true })}
          >
            Verify on {networks[destination].name} <ArrowRight />
          </Button>
          <p className={note}>
            Save the hashes first. Switching to the destination opens an offline session and clears this form.
          </p>
        </div>
      </section>
    </div>
  );
}
