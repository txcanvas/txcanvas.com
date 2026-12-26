import { useEffect, useState } from "react";
import { ArrowRight, ArrowRightLeft, Clock3 } from "lucide-react";
import { formatEther, formatUnits } from "viem";
import { mainnet } from "viem/chains";
import {
  BRIDGE_ROUTES,
  buildBridgeDeposit,
  buildSwapQuote,
  checkSwapTime,
  SWAP_ROUTERS,
  SWAP_TOKENS,
  type BridgeDestination,
  type DraftChainId,
  type SwapInput,
  type SwapQuote,
  type SwapRouter,
  type Transaction,
} from "@txcanvas/core";
import { compareSwapQuotes, readSwapAllowance } from "@txcanvas/sdk";
import { Button } from "@txcanvas/ui/button";
import { message } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";

type OpenBuilder = (draft: Transaction) => void;
const selectStyle = "h-12 w-full min-w-0 rounded-lg border border-line bg-inset px-3";
const note = "text-[13px] leading-relaxed text-muted-foreground";
const caution = "rounded-lg bg-amber-300/10 p-4 text-[13px] leading-relaxed text-amber-200";
const seconds = () => Math.floor(Date.now() / 1000);

export function RoutesTool({
  mode,
  chainId,
  openBuilder,
}: {
  mode: "swap" | "bridge";
  chainId: DraftChainId;
  openBuilder: OpenBuilder;
}) {
  const session = useNetwork();
  if (session.chainId !== chainId) return <ErrorNote>Check the selected network.</ErrorNote>;
  const key = mode + chainId + session.offline;
  if (mode === "bridge") return <Bridge key={key} openBuilder={openBuilder} />;
  if (chainId !== mainnet.id) {
    return (
      <section className="panel">
        <div className="panel-head"><h2>Swap</h2></div>
        <div className="panel-body grid gap-3">
          <p>Direct ETH ↔ USDC swaps use Uniswap V2 and SushiSwap V2 on Ethereum Mainnet.</p>
          <p className={note}>
            Choose Mainnet in the network menu to prepare a local draft with your own quote.
            To compare pool quotes, enable online access separately. Sepolia pools are unsupported.
          </p>
        </div>
      </section>
    );
  }
  return <Swap key={key} openBuilder={openBuilder} />;
}

function Swap({ openBuilder }: { openBuilder: OpenBuilder }) {
  const session = useNetwork();
  const { chainId, offline } = session;
  const [input, setInput] = useState<SwapInput>({
    chainId, pay: "ETH", amount: "", recipient: "", slippageBps: "50", deadlineMinutes: "10",
  });
  const [router, setRouter] = useState<SwapRouter>(SWAP_ROUTERS[0].name);
  const [output, setOutput] = useState("");
  const [selected, setSelected] = useState(0);
  const query = useRequest<SwapQuote[]>();
  const active = query.result?.[selected];
  const receive = input.pay === "ETH" ? "USDC" : "ETH";

  function edit(fields: Partial<SwapInput>) {
    query.reset();
    setInput((old) => ({ ...old, ...fields }));
    if (fields.pay || fields.amount !== undefined) setOutput("");
  }

  function preview() {
    setSelected(0);
    void query.run(async () => {
      if (offline) return [buildSwapQuote(input, router, output, seconds())];
      return compareSwapQuotes(session, input);
    });
  }

  return (
    <div className="workspace items-start">
      <form className="panel" onSubmit={(event) => { event.preventDefault(); preview(); }}>
        <div className="panel-head">
          <h2>Swap</h2>
          <span className={note}>Ethereum Mainnet · Exact input</span>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <div className="flex items-end gap-3">
            <Field
              label={"Pay " + input.pay}
              numeric
              value={input.amount}
              onChange={(amount) => edit({ amount })}
              placeholder="0.0"
            />
            <Button type="button" variant="outline" className="h-12" onClick={() => edit({ pay: receive, amount: "" })}>
              <ArrowRightLeft /> Pay {receive}
            </Button>
          </div>
          <Field
            label={"Recipient of " + receive}
            value={input.recipient}
            onChange={(recipient) => edit({ recipient })}
            placeholder="0x…"
          />
          <div className="grid grid-cols-2 gap-4">
            <Field
              label="Slippage (bps)"
              numeric
              value={input.slippageBps}
              onChange={(slippageBps) => edit({ slippageBps })}
            />
            <Field
              label="Deadline (minutes)"
              numeric
              value={input.deadlineMinutes}
              onChange={(deadlineMinutes) => edit({ deadlineMinutes })}
            />
          </div>
          <p className={note}>
            50 bps equals 0.5%. Choose 0–500 bps and 1–30 minutes from the quote request.
            You have 60 seconds to open the draft.
          </p>
          {offline ? (
            <>
              <label className="grid min-w-0 gap-2 font-medium">
                Router
                <select
                  className={selectStyle}
                  value={router}
                  onChange={(event) => {
                    query.reset();
                    setOutput("");
                    setRouter(event.target.value as SwapRouter);
                  }}
                >
                  {SWAP_ROUTERS.map((item) => <option key={item.name}>{item.name}</option>)}
                </select>
              </label>
              <Field
                label={"External quote (" + receive + ")"}
                numeric
                placeholder="Expected output before slippage"
                value={output}
                onChange={(value) => { query.reset(); setOutput(value); }}
              />
              <p className={note}>
                Offline. Verify the price and age of your external quote. Online mode can compare both
                pools. Changing mode clears this form.
              </p>
            </>
          ) : (
            <p className={note}>
              Comparing sends the input amount and direct WETH/USDC path to both routers via the Mainnet
              RPC. Your recipient stays local.
            </p>
          )}
          <ErrorNote>{query.error}</ErrorNote>
          <Button type="submit" size="lg" disabled={query.pending}>
            {offline ? "Preview swap" : query.pending ? "Comparing…" : "Compare quotes"} <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="Swap routes" aria-live="polite">
        <div className="panel-head"><h2>{offline ? "Manual quote" : "Pool quotes"}</h2></div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Direct path">{input.pay === "ETH" ? "ETH → WETH → USDC" : "USDC → WETH → ETH"}</Row>
            <Row label="WETH"><code className="text-xs">{SWAP_TOKENS.ETH.pathToken}</code></Row>
            <Row label="USDC"><code className="text-xs">{SWAP_TOKENS.USDC.pathToken}</code></Row>
          </dl>
          <p className={caution}>
            Compare the price independently. Thin liquidity, price changes and front-running can cause
            losses. Gas costs are excluded. A reverted swap can still cost gas.
          </p>
          {!offline && (
            <div className="grid gap-2">
              {(query.result?.map((quote) => quote.router) ?? SWAP_ROUTERS).map((item, index) => {
                const quote = query.result?.[index];
                return (
                  <button
                    key={item.name}
                    type="button"
                    disabled={!quote}
                    aria-pressed={!!quote && selected === index}
                    className="grid gap-1 rounded-lg border border-line p-3 text-left aria-pressed:border-accent aria-pressed:bg-accent/5"
                    onClick={() => setSelected(index)}
                  >
                    <span className="flex flex-wrap justify-between gap-2">
                      <strong>{item.name}</strong>
                      {quote && <span>{formatUnits(quote.amountOut, quote.receive.decimals)} {receive}</span>}
                    </span>
                    <code className="break-all text-xs text-muted-foreground">{item.address}</code>
                  </button>
                );
              })}
              {query.result && SWAP_ROUTERS.map((item) =>
                query.result?.some((quote) => quote.router.name === item.name)
                  ? null
                  : <p key={item.name} className={note}>{item.name} quote unavailable.</p>,
              )}
              {query.result?.length === 2 && <p className={note}>Select either route. Higher quoted output appears first.</p>}
            </div>
          )}
          {active && (
            <SwapDraft key={active.router.name + active.startedAt} quote={active} openBuilder={openBuilder} />
          )}
        </div>
      </section>
    </div>
  );
}

function SwapDraft({ quote, openBuilder }: { quote: SwapQuote; openBuilder: OpenBuilder }) {
  const session = useNetwork();
  const [owner, setOwner] = useState("");
  const lookup = useRequest<bigint>();
  const [expired, setExpired] = useState(false);
  const { pay, receive, amountIn, amountOut, minimumOut, approval, router, expiresAt } = quote;
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, expiresAt * 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  function open(tx: Transaction) {
    try {
      checkSwapTime(quote, seconds());
    } catch {
      setExpired(true);
      return;
    }
    openBuilder(tx);
  }

  if (expired) return <ErrorNote>Quote expired. Get a fresh quote before opening Builder.</ErrorNote>;
  return (
    <>
      <dl className="grid grid-cols-1 gap-3">
        <Row label={router.name}><code className="text-xs">{router.address}</code></Row>
        <Row label="Pay">{formatUnits(amountIn, pay.decimals)} {pay.symbol}</Row>
        <Row label="Quoted output">{formatUnits(amountOut, receive.decimals)} {receive.symbol}</Row>
        <Row label="Minimum output">
          <span className="text-accent">{formatUnits(minimumOut, receive.decimals)} {receive.symbol}</span>
        </Row>
        <Row label="Recipient"><code className="text-xs">{quote.recipient}</code></Row>
        <Row label="Swap deadline">{new Date(quote.deadline * 1000).toUTCString()}</Row>
      </dl>
      <p className={"flex items-center gap-2 " + note}>
        <Clock3 className="size-4 shrink-0" /> Open by {new Date(expiresAt * 1000).toUTCString()}.
        Check the deadline again before signing.
      </p>
      {approval ? (
        <div className="grid min-w-0 gap-3 rounded-lg border border-line p-4">
          <p className={note}>
            The signer needs an allowance of {String(amountIn)} USDC base units for {router.name}.
            An approval is a separate transaction and outlasts the quote. Revoke an existing allowance
            before replacing it. Get a fresh quote after approval.
          </p>
          {!session.offline && (
            <>
              <Field
                label="Owner for allowance lookup"
                value={owner}
                placeholder="0x…"
                onChange={(value) => { setOwner(value); lookup.reset(); }}
              />
              <p className={note}>Checking shares the owner and spender with the Mainnet RPC.</p>
              <Button
                type="button"
                variant="outline"
                disabled={lookup.pending}
                onClick={() => void lookup.run(() => readSwapAllowance(session, quote, owner))}
              >
                {lookup.pending ? "Checking…" : "Check allowance"}
              </Button>
              <ErrorNote>{lookup.error}</ErrorNote>
              {lookup.result !== undefined && (
                <p role="status" className="break-words text-accent">
                  {formatUnits(lookup.result, 6)} USDC allowed · {lookup.result >= amountIn ? "Sufficient" : "Insufficient"}
                </p>
              )}
            </>
          )}
          {!lookup.pending && (lookup.result === undefined || lookup.result === 0n) && (
            <Button type="button" variant="outline" onClick={() => open(approval)}>
              Open exact approval in builder
            </Button>
          )}
        </div>
      ) : <p className={note}>Paying native ETH requires no approval.</p>}
      <code className="break-all text-[13px] text-accent">{quote.signature}</code>
      <CodeOutput text={quote.tx.data} label="Copy calldata" />
      <Button type="button" onClick={() => open(quote.tx)}>Open swap in builder <ArrowRight /></Button>
    </>
  );
}

function Bridge({ openBuilder }: { openBuilder: OpenBuilder }) {
  const { chainId, name } = useNetwork();
  const [input, setInput] = useState({
    destination: "optimism" as BridgeDestination, recipient: "", amount: "", minGasLimit: "200000",
  });
  const [draft, setDraft] = useState<ReturnType<typeof buildBridgeDeposit>>();
  const [error, setError] = useState("");
  const destinations = BRIDGE_ROUTES[chainId];
  const route = destinations[input.destination];

  function edit(fields: Partial<typeof input>) {
    setInput((prev) => ({ ...prev, ...fields }));
    setDraft(undefined);
    setError("");
  }

  function preview() {
    try {
      setDraft(buildBridgeDeposit({ chainId, ...input }));
    } catch (cause) {
      setError(message(cause));
    }
  }

  return (
    <div className="workspace items-start">
      <form className="panel" onSubmit={(event) => { event.preventDefault(); preview(); }}>
        <div className="panel-head">
          <h2>Bridge</h2>
          <span className={note}>ETH deposit · L1 → L2</span>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <label className="grid min-w-0 gap-2 font-medium">
            Destination network
            <select
              className={selectStyle}
              value={input.destination}
              onChange={(event) => edit({ destination: event.target.value as BridgeDestination, recipient: "" })}
            >
              {Object.entries(destinations).map(([id, item]) => (
                <option key={id} value={id}>{item.name} · {item.chainId}</option>
              ))}
            </select>
          </label>
          <Field label="L2 recipient" value={input.recipient} onChange={(recipient) => edit({ recipient })} placeholder="0x…" />
          <Field label="Deposit amount (ETH)" numeric value={input.amount} onChange={(amount) => edit({ amount })} placeholder="0.0" />
          <Field label="Minimum L2 gas" numeric value={input.minGasLimit} onChange={(minGasLimit) => edit({ minGasLimit })} />
          <p className={note}>
            Choose 100,000–1,000,000 gas for L2 message execution. The default is a starting value.
            Check contract recipients carefully. Set the L1 transaction gas separately in Builder.
          </p>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg">Preview deposit <ArrowRight /></Button>
        </div>
      </form>
      <section className="panel" aria-label="Deposit route" aria-live="polite">
        <div className="panel-head"><h2>Standard Bridge</h2></div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Source">Ethereum {name} · {chainId}</Row>
            <Row label="Destination">{route.name} · {route.chainId}</Row>
            <Row label="L1 bridge"><code className="text-xs">{route.bridge}</code></Row>
            {draft && (
              <>
                <Row label="L2 recipient"><code className="text-xs">{draft.recipient}</code></Row>
                <Row label="Deposit">{formatEther(draft.tx.value)} ETH</Row>
                <Row label="Minimum L2 gas">{draft.minGasLimit}</Row>
                <Row label="Extra data">0x</Row>
              </>
            )}
          </dl>
          <p className={caution}>
            Verify the L1 bridge and control of the address on {route.name}. Contract addresses can
            belong to different accounts across chains. A confirmed L1 call can still leave a delayed
            or failed L2 deposit. Verify delivery on L2 before retrying.
          </p>
          <p className={note}>
            Prepared locally. No approval is required for ETH. Check bridge availability and fees
            independently. This tool does not monitor deposits or prepare withdrawals.
          </p>
          {draft && (
            <>
              <code className="break-all text-[13px] text-accent">{draft.signature}</code>
              <CodeOutput text={draft.tx.data} label="Copy calldata" />
              <Button type="button" onClick={() => openBuilder(draft.tx)}>Open deposit in builder <ArrowRight /></Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
