import { useEffect, useState } from "react";
import { ArrowRight, ArrowRightLeft, Clock3 } from "lucide-react";
import { formatUnits } from "viem";
import {
  buildSwapQuote,
  checkSwapTime,
  isSwapChain,
  swapMarket,
  type SwapSymbol,
  type DraftChainId,
  type SwapInput,
  type SwapQuote,
  type SwapRouter,
  type Transaction,
} from "@txcanvas/core";
import { compareSwapQuotes, readSwapAllowance } from "@txcanvas/sdk";
import { Button } from "@txcanvas/ui/button";
import { Bridge } from "./bridge";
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
  if (!isSwapChain(chainId)) {
    return (
      <section className="panel">
        <div className="panel-head">
          <h2>Swap</h2>
        </div>
        <div className="panel-body grid gap-3">
          <p>Choose Ethereum Mainnet, OP Mainnet, Base or Arbitrum One for swaps.</p>
          <p className={note}>
            Enter a manual quote offline, or enable online access to check direct and two-hop paths. Sepolia
            pools are unsupported.
          </p>
        </div>
      </section>
    );
  }
  return <Swap key={key} openBuilder={openBuilder} />;
}

function pathSymbol(symbol: SwapSymbol) {
  return symbol === "ETH" ? "WETH" : symbol;
}

function routeLabel(router: SwapRouter, via?: SwapSymbol) {
  return router + (via ? " · via " + pathSymbol(via) : " · direct");
}

function Swap({ openBuilder }: { openBuilder: OpenBuilder }) {
  const session = useNetwork();
  const { chainId, offline } = session;
  const { name, tokens, routers } = swapMarket(chainId);
  const [input, setInput] = useState<SwapInput>({
    chainId,
    pay: "ETH",
    receive: "USDC",
    amount: "",
    recipient: "",
    slippageBps: "50",
    deadlineMinutes: "10",
  });
  const [router, setRouter] = useState<SwapRouter>(routers[0].name);
  const [output, setOutput] = useState("");
  const [selected, setSelected] = useState(0);
  const query = useRequest<SwapQuote[]>();
  const active = query.result?.[selected];
  const receive = input.receive ?? "USDC";
  const candidates = routers.flatMap((item) =>
    (input.via ? [undefined, input.via] : [undefined]).map((via) => ({
      router: item,
      label: routeLabel(item.name, via),
    })),
  );
  const quoted = query.result?.map((item) => ({
    router: item.router,
    label: routeLabel(item.router.name, item.via?.symbol),
  }));
  const via = active ? active.via?.symbol : input.via;
  const path = [input.pay, ...(via ? [via] : []), receive];

  function edit(fields: Partial<SwapInput>) {
    query.reset();
    setInput((old) => ({ ...old, ...fields }));
    if (fields.pay || fields.receive || "via" in fields || fields.amount !== undefined) setOutput("");
  }

  function changePair(pay: SwapSymbol, receive: SwapSymbol) {
    edit({ pay, receive, via: undefined, amount: "" });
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
      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          preview();
        }}
      >
        <div className="panel-head">
          <h2>Swap</h2>
          <span className={note}>{name} · Exact input</span>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <div className="grid grid-cols-2 gap-4">
            <label className="grid min-w-0 gap-2 font-medium">
              Pay token
              <select
                className={selectStyle}
                value={input.pay}
                onChange={(event) => {
                  const next = event.target.value as SwapSymbol;
                  changePair(next, next === receive ? input.pay : receive);
                }}
              >
                {tokens.map(({ symbol }) => (
                  <option key={symbol}>{symbol}</option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-2 font-medium">
              Receive token
              <select
                className={selectStyle}
                value={receive}
                onChange={(event) => {
                  const next = event.target.value as SwapSymbol;
                  changePair(next === input.pay ? receive : input.pay, next);
                }}
              >
                {tokens.map(({ symbol }) => (
                  <option key={symbol}>{symbol}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-end gap-3">
            <Field
              label={"Pay " + input.pay}
              numeric
              value={input.amount}
              onChange={(amount) => edit({ amount })}
              placeholder="0.0"
            />
            <Button
              type="button"
              variant="outline"
              className="h-12"
              onClick={() => changePair(receive, input.pay)}
            >
              <ArrowRightLeft /> Pay {receive}
            </Button>
          </div>
          <label className="grid min-w-0 gap-2 font-medium">
            Swap path
            <select
              className={selectStyle}
              value={input.via ?? ""}
              onChange={(event) => edit({ via: (event.target.value || undefined) as SwapSymbol | undefined })}
            >
              <option value="">Direct</option>
              {tokens
                .filter(({ symbol }) => symbol !== input.pay && symbol !== receive)
                .map(({ symbol }) => (
                  <option key={symbol} value={symbol}>
                    {offline ? "Via " : "Direct and via "}
                    {pathSymbol(symbol)}
                  </option>
                ))}
            </select>
          </label>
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
            50 bps equals 0.5%. Choose 0–500 bps and 1–30 minutes from the quote request. You have 60 seconds
            to open the draft.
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
                  {routers.map((item) => (
                    <option key={item.name}>{item.name}</option>
                  ))}
                </select>
              </label>
              <Field
                label={"External quote (" + receive + ")"}
                numeric
                placeholder="Expected output before slippage"
                value={output}
                onChange={(value) => {
                  query.reset();
                  setOutput(value);
                }}
              />
              <p className={note}>
                Offline. Verify your quote matches this chain, router and path. Check the price and timestamp.
                Changing mode clears this form.
              </p>
            </>
          ) : (
            <p className={note}>
              Comparing sends the amount and selected paths to the {name} RPC. Your recipient stays local.
              Pools can be missing or have little liquidity.
            </p>
          )}
          <ErrorNote>{query.error}</ErrorNote>
          <Button type="submit" size="lg" disabled={query.pending}>
            {offline ? "Preview swap" : query.pending ? "Comparing…" : "Compare quotes"} <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="Swap routes" aria-live="polite">
        <div className="panel-head">
          <h2>{offline ? "Manual quote" : "Pool quotes"}</h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Network">
              {name} · {chainId}
            </Row>
            <Row label={active ? "Selected path" : "Token path"}>{path.map(pathSymbol).join(" → ")}</Row>
            {path.map((symbol) => (
              <Row key={symbol} label={pathSymbol(symbol)}>
                <code className="text-xs">{tokens.find((token) => token.symbol === symbol)?.pathToken}</code>
              </Row>
            ))}
          </dl>
          {(input.pay === "ETH" || receive === "ETH") && (
            <p className={note}>
              The router {input.pay === "ETH" ? "wraps ETH at entry" : "unwraps WETH at exit"}.
            </p>
          )}
          <p className={caution}>
            Compare the price independently. Thin liquidity, price changes and front-running can cause losses.
            Gas costs are excluded. A reverted swap can still cost gas.
          </p>
          {!offline && (
            <div className="grid gap-2">
              {(quoted ?? candidates).map(({ router: item, label }, index) => {
                const quote = query.result?.[index];
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={!quote}
                    aria-pressed={!!quote && selected === index}
                    className="grid gap-1 rounded-lg border border-line p-3 text-left aria-pressed:border-accent aria-pressed:bg-accent/5"
                    onClick={() => setSelected(index)}
                  >
                    <span className="flex flex-wrap justify-between gap-2">
                      <strong>{label}</strong>
                      {quote && (
                        <span>
                          {formatUnits(quote.amountOut, quote.receive.decimals)} {receive}
                        </span>
                      )}
                    </span>
                    <code className="break-all text-xs text-muted-foreground">{item.address}</code>
                  </button>
                );
              })}
              {quoted &&
                candidates.map(({ label }) =>
                  quoted.some((item) => item.label === label) ? null : (
                    <p key={label} className={note}>
                      {label} quote unavailable.
                    </p>
                  ),
                )}
              {quoted && quoted.length > 1 && (
                <p className={note}>Select a route. Higher quoted output appears first.</p>
              )}
            </div>
          )}
          {active && (
            <SwapDraft key={selected + ":" + active.startedAt} quote={active} openBuilder={openBuilder} />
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
        <Row label={router.name}>
          <code className="text-xs">{router.address}</code>
        </Row>
        <Row label="Pay">
          {formatUnits(amountIn, pay.decimals)} {pay.symbol}
        </Row>
        <Row label="Quoted output">
          {formatUnits(amountOut, receive.decimals)} {receive.symbol}
        </Row>
        <Row label="Minimum output">
          <span className="text-accent">
            {formatUnits(minimumOut, receive.decimals)} {receive.symbol}
          </span>
        </Row>
        <Row label="Recipient">
          <code className="text-xs">{quote.recipient}</code>
        </Row>
        <Row label="Swap deadline">{new Date(quote.deadline * 1000).toUTCString()}</Row>
      </dl>
      <p className={"flex items-center gap-2 " + note}>
        <Clock3 className="size-4 shrink-0" /> Open by {new Date(expiresAt * 1000).toUTCString()}. Check the
        deadline again before signing.
      </p>
      {approval ? (
        <div className="grid min-w-0 gap-3 rounded-lg border border-line p-4">
          <p className={note}>
            The signer needs an allowance of {String(amountIn)} {pay.symbol} base units for {router.name}. An
            approval is a separate transaction and outlasts the quote. Revoke an existing allowance before
            replacing it. Get a fresh quote after approval.
          </p>
          {!session.offline && (
            <>
              <Field
                label="Owner for allowance lookup"
                value={owner}
                placeholder="0x…"
                onChange={(value) => {
                  setOwner(value);
                  lookup.reset();
                }}
              />
              <p className={note}>Checking shares the owner and spender with the {session.name} RPC.</p>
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
                <p role="status" className={lookup.result >= amountIn ? "break-words text-accent" : "break-words text-amber-200"}>
                  {formatUnits(lookup.result, pay.decimals)} {pay.symbol} allowed ·{" "}
                  {lookup.result >= amountIn ? "Sufficient" : "Insufficient. Swapping from this owner may revert."}
                  {lookup.result > 0n && lookup.result < amountIn && " Revoke the current allowance in Assets before setting a new one."}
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
      ) : (
        <p className={note}>Paying native ETH requires no approval.</p>
      )}
      <code className="break-all text-[13px] text-accent">{quote.signature}</code>
      <CodeOutput text={quote.tx.data} label="Copy calldata" />
      <Button type="button" onClick={() => open(quote.tx)}>
        Open swap in builder <ArrowRight />
      </Button>
    </>
  );
}
