import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowRightLeft, Clock3 } from "lucide-react";
import { formatUnits } from "viem";
import {
  buildSwapQuote,
  buildWethCall,
  checkSwapTime,
  hasV2,
  hasVelodrome,
  isSwapChain,
  swapCandidates,
  swapMarket,
  V3_FEES,
  v3Deployment,
  type V3Fee,
  type SwapProtocol,
  type SwapSymbol,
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

export function RoutesTool({ chainId, openBuilder }: { chainId: DraftChainId; openBuilder: OpenBuilder }) {
  const session = useNetwork();
  if (session.chainId !== chainId) return <ErrorNote>Check the selected network.</ErrorNote>;
  if (!isSwapChain(chainId)) {
    return (
      <section className="panel">
        <div className="panel-head">
          <h2>Swap</h2>
        </div>
        <div className="panel-body grid gap-3">
          <p>
            Choose a mainnet for swaps. Supported networks include Ethereum, OP, Base, Arbitrum One, Unichain,
            Zora, World Chain, Mode, Ink, Linea, Soneium, MegaETH, Morph, Robinhood Chain, Katana, Metal L2,
            Taiko Mainnet, ZKsync Era, Hemi, LightLink Phoenix and Boba Network.
          </p>
          <p className={note}>
            {session.name} pools are unsupported. On a mainnet, enter a manual quote offline or enable online
            access to compare pool quotes.
          </p>
        </div>
      </section>
    );
  }
  return <SwapActions key={chainId + "-" + session.offline} openBuilder={openBuilder} />;
}

const actions = [
  { id: "v2", name: "V2 trade" },
  { id: "v3", name: "V3 trade" },
  { id: "velodrome", name: "Velodrome" },
  { id: "wrap", name: "Wrap ETH" },
  { id: "unwrap", name: "Unwrap WETH" },
] as const;

function SwapActions({ openBuilder }: { openBuilder: OpenBuilder }) {
  const { chainId } = useNetwork();
  const { protocol } = swapMarket(chainId);
  const available = actions.filter((item) => {
    if (item.id === "v2") return hasV2(chainId);
    if (item.id === "velodrome") return hasVelodrome(chainId);
    if (item.id === "v3") return !!v3Deployment(chainId);
    return true;
  });
  const [action, setAction] = useState<(typeof actions)[number]["id"]>(protocol);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div
        role="group"
        aria-label="Swap action"
        className={
          "grid w-full max-w-lg gap-1 rounded-lg border border-line bg-inset p-1 " +
          (available.length === 5
            ? "grid-cols-3 sm:grid-cols-5"
            : available.length === 4
              ? "grid-cols-2 sm:grid-cols-4"
              : "grid-cols-3")
        }
      >
        {available.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-pressed={action === item.id}
            onClick={() => setAction(item.id)}
            className="min-h-9 rounded-md text-[13px] font-medium text-muted-foreground hover:text-white aria-pressed:bg-raised aria-pressed:text-white max-sm:text-xs"
          >
            {item.name}
          </button>
        ))}
      </div>
      {action === "wrap" || action === "unwrap" ? (
        <WethConversion key={action} action={action} openBuilder={openBuilder} />
      ) : (
        <Swap key={action} protocol={action} openBuilder={openBuilder} />
      )}
    </div>
  );
}

function WethConversion({ action, openBuilder }: { action: "wrap" | "unwrap"; openBuilder: OpenBuilder }) {
  const { chainId } = useNetwork();
  const { name, weth } = swapMarket(chainId);
  const [amount, setAmount] = useState("");
  const [draft, setDraft] = useState<ReturnType<typeof buildWethCall>>();
  const [error, setError] = useState("");
  const wrap = action === "wrap";
  const pay = wrap ? "ETH" : "WETH";
  const receive = wrap ? "WETH" : "ETH";

  function preview() {
    try {
      setDraft(buildWethCall({ chainId, action, amount }));
    } catch (cause) {
      setError(message(cause));
    }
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
          <h2>{wrap ? "Wrap ETH" : "Unwrap WETH"}</h2>
          <span className={note}>{name}</span>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <Field
            label={"Amount (" + pay + ")"}
            numeric
            placeholder="0.0"
            value={amount}
            onChange={(value) => {
              setAmount(value);
              setDraft(undefined);
              setError("");
            }}
          />
          <p className={note}>
            The WETH contract converts 1 ETH to 1 WETH and back. This local preview needs no pool, price quote
            or approval. Keep ETH available to pay network fees.
            {chainId === 747474 && " Katana uses the Vault Bridge WETH contract (vbETH)."}
          </p>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg">
            Preview {action} <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="WETH conversion" aria-live="polite">
        <div className="panel-head">
          <h2>
            {pay} → {receive}
          </h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Network">
              {name} · {chainId}
            </Row>
            <Row label="WETH contract">
              <code className="text-xs">{weth}</code>
            </Row>
            <Row label="Recipient">Calling account</Row>
            {draft && (
              <>
                <Row label="Pay">
                  {formatUnits(draft.amount, 18)} {pay}
                </Row>
                <Row label="Receive">
                  {formatUnits(draft.amount, 18)} {receive}
                </Row>
                <Row label="Native value">{formatUnits(draft.tx.value, 18)} ETH</Row>
              </>
            )}
          </dl>
          <p className={caution}>
            The contract credits the caller. A Safe or forwarder receives the assets when it calls on your
            behalf. {!wrap && "Confirm the caller can accept ETH with limited gas."}
          </p>
          {draft && (
            <>
              <code className="text-[13px] text-accent">{draft.signature}</code>
              <CodeOutput text={draft.tx.data} label="Copy calldata" />
              <Button type="button" onClick={() => openBuilder(draft.tx)}>
                Open {action} in builder <ArrowRight />
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function pathSymbol(symbol: SwapSymbol) {
  return symbol === "ETH" ? "WETH" : symbol;
}

function routeLabel(router: SwapRouter, via?: SwapSymbol, fee?: V3Fee, stable?: boolean) {
  if (fee) return router + " · " + fee / 10000 + "%";
  const pool = router === "Velodrome" ? (stable ? " · stable" : " · volatile") : "";
  return router + pool + (via ? " · via " + pathSymbol(via) : " · direct");
}

function Swap({ protocol, openBuilder }: { protocol: SwapProtocol; openBuilder: OpenBuilder }) {
  const session = useNetwork();
  const { chainId, offline } = session;
  const { name, tokens, routers, defaultReceive, quoter } = useMemo(() => {
    const market = swapMarket(chainId, protocol);
    // Keep the default pair first. Alphabetize the remaining symbols in all three selectors.
    const [pay, receive, ...others] = market.tokens;
    others.sort((a, b) => a.symbol.localeCompare(b.symbol, "en"));
    return { ...market, tokens: [pay, receive, ...others] };
  }, [chainId, protocol]);
  const v3 = protocol === "v3";
  const [input, setInput] = useState<SwapInput>({
    chainId,
    pay: v3 ? "WETH" : "ETH",
    protocol,
    fee: v3 && offline ? 3000 : undefined,
    receive: defaultReceive,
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
  const receive = input.receive ?? defaultReceive;
  const candidates = routers.flatMap((item) =>
    swapCandidates(input).map((trade) => ({
      router: item,
      label: routeLabel(item.name, trade.via, trade.fee, trade.stable),
    })),
  );
  const quoted = query.result?.map((item) => ({
    router: item.router,
    label: routeLabel(item.router.name, item.via?.symbol, item.fee, item.stable),
  }));
  const via = active ? active.via?.symbol : input.via;
  const path = [input.pay, ...(via ? [via] : []), receive];

  function edit(fields: Partial<SwapInput>) {
    query.reset();
    setInput((old) => ({ ...old, ...fields }));
    if (
      fields.pay ||
      fields.receive ||
      "via" in fields ||
      "fee" in fields ||
      "stable" in fields ||
      fields.amount !== undefined
    ) {
      setOutput("");
    }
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
          {v3 ? (
            <>
              <label className="grid min-w-0 gap-2 font-medium">
                V3 pool fee
                <select
                  className={selectStyle}
                  value={input.fee ?? ""}
                  onChange={(event) =>
                    edit({ fee: event.target.value ? (Number(event.target.value) as V3Fee) : undefined })
                  }
                >
                  {!offline && <option value="">Compare four fee tiers</option>}
                  {V3_FEES.map((fee) => (
                    <option key={fee} value={fee}>
                      {fee / 10000}%
                    </option>
                  ))}
                </select>
              </label>
              <p className={note}>
                Uniswap V3 uses a direct ERC-20 pool. Choose Wrap ETH first to fund a WETH swap. WETH output
                stays wrapped until you unwrap it separately.
              </p>
            </>
          ) : (
            <label className="grid min-w-0 gap-2 font-medium">
              Swap path
              <select
                className={selectStyle}
                value={input.via ?? ""}
                onChange={(event) =>
                  edit({ via: (event.target.value || undefined) as SwapSymbol | undefined })
                }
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
          )}
          {protocol === "velodrome" && (
            <label className="grid min-w-0 gap-2 font-medium">
              Velodrome pool type
              <select
                className={selectStyle}
                value={input.stable ? "stable" : "volatile"}
                onChange={(event) => edit({ stable: event.target.value === "stable" })}
              >
                <option value="volatile">Volatile</option>
                <option value="stable">Stable</option>
              </select>
              <span className={note}>
                Applies to each hop. Check that a classic pool exists for each pair.
                {chainId === 57073 && " This route excludes concentrated liquidity pools on Ink."}
                {chainId === 1750 && " Check available liquidity on Metal L2 before using a manual quote."}
              </span>
            </label>
          )}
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
            {quoter && !offline && (
              <Row label="QuoterV2">
                <code className="text-xs">{quoter}</code>
              </Row>
            )}
            <Row label={active ? "Selected path" : "Token path"}>{path.map(pathSymbol).join(" → ")}</Row>
            {path.map((symbol) => (
              <Row key={symbol} label={pathSymbol(symbol)}>
                <code className="text-xs">{tokens.find((token) => token.symbol === symbol)?.pathToken}</code>
              </Row>
            ))}
          </dl>
          {chainId === 747474 && path.some((symbol) => symbol === "ETH" || symbol.startsWith("vb")) && (
            <p className={note}>
              Katana uses Vault Bridge assets. WETH is vbETH. Verify the vault token address and review the
              underlying lending and bridge risks.
            </p>
          )}
          {chainId === 43111 && path.includes("cbBTC") && (
            <p className={note}>
              On Hemi this is the Ethereum bridge version of cbBTC. The OFT version has a separate contract
              and balance.
            </p>
          )}
          {chainId === 324 && (
            <p className={note}>
              ZKsync Era supports EIP-1559 transactions. Set the priority fee to zero when reviewing the
              draft.
            </p>
          )}
          {chainId === 34443 && path.includes("USDC") && (
            <p className={note}>USDC on Mode is bridged from Ethereum. Verify the token contract.</p>
          )}
          {(path.includes("USDC.e") || path.includes("USDbC")) && (
            <p className={note}>
              {path.includes("USDC.e") ? "USDC.e" : "USDbC"} is bridged.
              {tokens.some(({ symbol }) => symbol === "USDC")
                ? " Native USDC has a separate contract and balance on " + name + "."
                : " Verify the bridge and token contract on " + name + "."}
            </p>
          )}
          {(path.includes("ENJOY") || path.includes("IMAGINE")) && (
            <p className={note}>
              These Zora community tokens can have very little liquidity.
              {path.includes("ENJOY") && " The ENJOY owner can pause transfers and mint tokens."}
            </p>
          )}
          {path.includes("USDzC") && (
            <p className={note}>
              USDzC on Zora is USDC bridged from Ethereum. Verify the bridge and token address.
            </p>
          )}
          {path.includes("USDm") && (
            <p className={note}>USDm is MegaUSD on MegaETH. It uses 18 decimals. Gas is paid in ETH.</p>
          )}
          {path.includes("mUSD") && (
            <p className={note}>mUSD is MetaMask USD on {name}. It uses 6 decimals.</p>
          )}
          {path.includes("USDT.e") && (
            <p className={note}>USDT.e is bridged. Direct USDT0 transfers use a separate token on Morph.</p>
          )}
          {path.includes("USDG") && (
            <p className={note}>USDG is Global Dollar. Check the 6-decimal contract on {name}.</p>
          )}
          {path.some((symbol) => ["sDAI", "syrupUSDC", "syrupUSDT", "STCUSD", "USDmY"].includes(symbol)) && (
            <p className={note}>
              These vault shares can trade at a different rate from the underlying asset.
            </p>
          )}
          {path.includes("USDT0") && (
            <p className={note}>USDT0 uses the USD₮0 token contract on {name}. Verify its address.</p>
          )}
          {path.includes("USDT") && chainId !== 1 && (
            <p className={note}>This USDT deployment is bridged. Verify the token and its origin.</p>
          )}
          {path.includes("wstETH") && (
            <p className={note}>wstETH represents wrapped staking shares. Its rate against ETH can change.</p>
          )}
          {path.some((symbol) => ["weETH", "ezETH", "wrsETH", "rsETH", "pufETH"].includes(symbol)) && (
            <p className={note}>
              Restaking tokens carry additional protocol risks. Their exchange rates against ETH can change.
            </p>
          )}
          {!v3 && (input.pay === "ETH" || receive === "ETH") && (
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
        {quote.fee !== undefined && <Row label="V3 pool fee">{quote.fee / 10000}%</Row>}
        {quote.stable !== undefined && <Row label="Pool type">{quote.stable ? "Stable" : "Volatile"}</Row>}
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
                <p
                  role="status"
                  className={
                    lookup.result >= amountIn ? "break-words text-accent" : "break-words text-amber-200"
                  }
                >
                  {formatUnits(lookup.result, pay.decimals)} {pay.symbol} allowed ·{" "}
                  {lookup.result >= amountIn
                    ? "Sufficient"
                    : "Insufficient. Swapping from this owner may revert."}
                  {lookup.result > 0n &&
                    lookup.result < amountIn &&
                    " Revoke the current allowance in Assets before setting a new one."}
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
      {quote.fee !== undefined && (
        <p className={note}>
          SwapRouter02 runs one exactInputSingle call inside a deadline-checked multicall. The transaction
          sends zero ETH. Verify the minimum output, recipient and fee tier.
        </p>
      )}
      <code className="break-all text-[13px] text-accent">{quote.signature}</code>
      <CodeOutput text={quote.tx.data} label="Copy calldata" />
      <Button type="button" onClick={() => open(quote.tx)}>
        Open swap in builder <ArrowRight />
      </Button>
    </>
  );
}
