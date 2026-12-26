import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatEther, formatUnits } from "viem";
import {
  BRIDGE_ROUTES,
  cctpNetwork,
  oftChains,
  stargateChains,
  amountInUnits,
  arbGateways,
  type ArbRetryableFees,
  bridgeWithdrawalRoute,
  bridgeTokenPairs,
  type DraftChainId,
  buildBridgeDeposit,
  buildBridgeWithdrawal,
  isBridgeDepositSource,
  type BridgeDestination,
  type Transaction,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { useBridgeHistory } from "./use-bridge-history";
import { BridgeHistory } from "./bridge-history";
import type { BridgeTransfer } from "@txcanvas/core";
import { LayerZeroBridge } from "./layerzero-bridge";
import { DirectBridge, type DirectRoute } from "./cctp";
import { WithdrawalTracker } from "./withdrawal-tracker";
import { suggestArbFees, verifyBridgePair } from "@txcanvas/sdk";
import { message, networks, rpcUrls } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, Row, useRequest } from "./common";

const empty = { token: "ETH", recipient: "", amount: "", minGasLimit: "200000" };
const emptyFees: ArbRetryableFees = { gasLimit: "", maxFeeGwei: "", maxSubmissionCostWei: "" };
const note = "text-[13px] leading-relaxed text-muted-foreground";

type OpenBuilder = (draft: Transaction) => void;

export function Bridge({
  switchNetwork,
  openBuilder,
  claimSource,
  direct,
  onDirect,
  onTrack,
}: {
  switchNetwork: (id: DraftChainId) => void;
  openBuilder: OpenBuilder;
  claimSource?: DraftChainId;
  direct?: DirectRoute;
  onDirect: (route: DirectRoute) => void;
  onTrack: (source?: DraftChainId, parent?: DraftChainId) => void;
}) {
  const { chainId } = useNetwork();
  const history = useBridgeHistory();
  const [prefill, setPrefill] = useState<BridgeTransfer>();
  const reviewing =
    prefill &&
    prefill.destination === chainId &&
    (direct?.receiving
      ? direct.source === prefill.source && (direct.asset ?? "USDC") === prefill.kind
      : claimSource === prefill.source)
      ? prefill
      : undefined;
  const activeChecks = history.entries.filter((e) => e.activity).length;
  if (history.open)
    return (
      <div className="mt-4 grid min-w-0 gap-4">
        <div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              history.setOpen(false);
              setPrefill(undefined);
            }}
          >
            Back to bridge
          </Button>
        </div>
        <BridgeHistory
          switchNetwork={switchNetwork}
          review={(transfer) => {
            const { kind, source, destination } = transfer;
            setPrefill(transfer);
            history.setOpen(false);
            if (kind === "standard" || kind === "arbitrum") onTrack(source);
            else
              onDirect({ source, destination, asset: kind === "USDC" ? undefined : kind, receiving: true });
          }}
        />
      </div>
    );
  const historyButton = (
    <Button
      size="sm"
      variant="outline"
      aria-label="Bridge history"
      onClick={() => {
        setPrefill(undefined);
        history.setOpen(true);
      }}
    >
      Bridge history {history.entries.length > 0 && " · " + history.entries.length}{" "}
      {activeChecks > 0 && " · " + activeChecks + " active"}
    </Button>
  );
  const parent = bridgeWithdrawalRoute(chainId);
  const canonical = !!parent || isBridgeDepositSource(chainId);
  const oftSupported = oftChains.some((chain) => chain.chainId === chainId);
  const circle = cctpNetwork(chainId);
  const canSend = circle.chains.some((chain) => chain.chainId === chainId);
  const nativeSupported = stargateChains.some((chain) => chain.chainId === chainId);
  const nativeDestination = chainId === 8453 ? 42161 : 8453;
  const directs: { label: string; route: DirectRoute }[] = [];
  if (nativeSupported)
    directs.push({
      label: "Direct ETH",
      route: { source: chainId, destination: nativeDestination, receiving: false, asset: "ETH" },
    });
  if (canSend)
    directs.push({
      label: "Direct USDC",
      route: {
        source: chainId,
        destination: circle.testnet ? (chainId === 84532 ? 421614 : 84532) : nativeDestination,
        receiving: false,
      },
    });
  if (oftSupported)
    directs.push({
      label: "Direct USDT0",
      route: { source: chainId, destination: chainId === 10 ? 42161 : 10, receiving: false, asset: "USDT0" },
    });
  // Default to USDC on chains with multiple direct presets and no canonical bridge.
  const selected =
    direct ?? (canonical ? undefined : (directs.find((d) => !d.route.asset)?.route ?? directs[0]?.route));
  const tracking = !selected && claimSource !== undefined && !parent;
  if (!canonical && !selected)
    return (
      <div className="panel p-5 text-muted-foreground">
        <div className="mb-3">{historyButton}</div>
        No bridge presets on {networks[chainId].name}. Choose a supported source in the network menu.
      </div>
    );
  return (
    <div className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Bridge tools">
        {canonical && (
          <>
            <Button
              size="sm"
              variant={tracking || selected ? "outline" : "default"}
              aria-pressed={!tracking && !selected}
              onClick={() => {
                setPrefill(undefined);
                onTrack();
              }}
            >
              {parent ? "Withdraw" : "Deposit"}
            </Button>
            <Button
              size="sm"
              variant={tracking ? "default" : "outline"}
              aria-pressed={tracking}
              onClick={() => {
                setPrefill(undefined);
                if (parent) onTrack(chainId, parent.chainId);
                else if (!tracking && isBridgeDepositSource(chainId))
                  onTrack(BRIDGE_ROUTES[chainId].optimism.chainId);
              }}
            >
              {parent ? "Track on " + parent.name : "Track & claim"}
            </Button>
          </>
        )}
        {directs.map(({ label, route }) => {
          const active = selected !== undefined && selected.asset === route.asset;
          return (
            <Button
              key={label}
              size="sm"
              variant={active ? "default" : "outline"}
              aria-pressed={active}
              onClick={() => {
                if (!active) {
                  setPrefill(undefined);
                  onDirect(route);
                }
              }}
            >
              {label}
            </Button>
          );
        })}
        {historyButton}
      </div>
      {selected?.asset ? (
        <LayerZeroBridge
          key={[selected.asset, selected.source, selected.destination, selected.receiving].join("-")}
          route={selected}
          asset={selected.asset}
          initial={reviewing}
          select={(route) => {
            setPrefill(undefined);
            onDirect(route);
          }}
          openBuilder={openBuilder}
        />
      ) : selected ? (
        <DirectBridge
          key={selected.source + "-" + selected.destination + "-" + selected.receiving}
          route={selected}
          initial={reviewing}
          select={(route) => {
            setPrefill(undefined);
            onDirect(route);
          }}
          openBuilder={openBuilder}
        />
      ) : tracking ? (
        <WithdrawalTracker
          key={claimSource}
          source={claimSource}
          initial={reviewing?.hash}
          select={(source) => {
            setPrefill(undefined);
            onTrack(source);
          }}
          openBuilder={openBuilder}
        />
      ) : (
        <BridgeForm openBuilder={openBuilder} />
      )}
    </div>
  );
}

function BridgeForm({ openBuilder }: { openBuilder: OpenBuilder }) {
  const { chainId, name, offline, signal } = useNetwork();
  const [fees, setFees] = useState(emptyFees);
  const [sender, setSender] = useState("");
  const [consent, setConsent] = useState(false);
  const verification = useRequest<boolean>();
  const estimate = useRequest<ArbRetryableFees>();
  const checkController = useRef<AbortController | null>(null);
  const feeController = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      checkController.current?.abort();
      feeController.current?.abort();
    },
    [],
  );
  const [destination, setDestination] = useState<BridgeDestination>("optimism");
  const [input, setInput] = useState(empty);
  const [draft, setDraft] = useState<ReturnType<typeof buildBridgeDeposit>>();
  const [direct, setDirect] = useState(false);
  const [error, setError] = useState("");
  const routes = isBridgeDepositSource(chainId) ? BRIDGE_ROUTES[chainId] : undefined;
  const route = routes ? routes[destination] : bridgeWithdrawalRoute(chainId);
  if (!route) return <ErrorNote>No supported native ETH bridge for this source network.</ErrorNote>;

  const source = routes ? (chainId === 1 ? "Ethereum Mainnet" : "Ethereum Sepolia") : name;
  const action = routes ? "Deposit" : "Withdrawal";
  const level = routes ? "L2" : "L1";
  const standard = route.protocol === "standard";
  const l2 = routes ? route.chainId : chainId;
  const pairs = bridgeTokenPairs(l2);
  const token = pairs.find((pair) => pair.symbol === input.token);
  const localSymbol = routes && token ? token.l1Symbol : input.token;
  const selfDeposit = !standard && !!routes && !token;
  const arbToken = !standard && !!token;
  const retryable = arbToken && !!routes;
  const target = arbToken ? (routes ? arbGateways.l1Router : arbGateways.l2Router) : route.bridge;
  const contract = arbToken
    ? "Arbitrum Gateway Router"
    : standard
      ? "Standard Bridge"
      : selfDeposit
        ? "Arbitrum Inbox"
        : "ArbSys";

  const blocked = !!(verification.pending || verification.error || estimate.pending || estimate.error);

  function clearPreview() {
    setDraft(undefined);
    setDirect(false);
    setError("");
  }

  function resetFees() {
    feeController.current?.abort();
    estimate.reset();
    setFees(emptyFees);
    clearPreview();
  }
  function edit(fields: Partial<typeof empty>) {
    setInput((prev) => ({ ...prev, ...fields }));
    resetFees();
    if (fields.token !== undefined) {
      checkController.current?.abort();
      verification.reset();
      setConsent(false);
      setSender("");
    }
  }
  function editFees(field: keyof ArbRetryableFees, value: string) {
    feeController.current?.abort();
    estimate.reset();
    setFees({ ...fees, [field]: value });
    clearPreview();
  }
  function checkPair() {
    if (!token || !consent || offline) return;
    clearPreview();
    const controller = new AbortController();
    checkController.current = controller;
    void verification.run(async () => {
      await verifyBridgePair({
        l2,
        symbol: token.symbol,
        l1Url: rpcUrls[1],
        l2Url: rpcUrls[l2],
        offline,
        confirmed: consent,
        signal: AbortSignal.any([signal, controller.signal]),
      });
      return true;
    });
  }
  async function estimateTicket() {
    if (!token || !retryable || !consent || offline) return;
    resetFees();
    const controller = new AbortController();
    feeController.current = controller;
    const result = await estimate.run(() =>
      suggestArbFees({
        pair: token,
        sender,
        recipient: input.recipient,
        amount: amountInUnits(input.amount, token.decimals),
        l1Url: rpcUrls[1],
        l2Url: rpcUrls[l2],
        offline,
        confirmed: consent,
        signal: AbortSignal.any([signal, controller.signal]),
      }),
    );
    if (result && !controller.signal.aborted && !signal.aborted) setFees(result);
  }

  function preview() {
    if (blocked) return;
    try {
      const fields = {
        chainId,
        ...input,
        retryable: retryable ? fees : undefined,
        minGasLimit: standard ? input.minGasLimit : "",
      };
      setDraft(routes ? buildBridgeDeposit({ ...fields, destination }) : buildBridgeWithdrawal(fields));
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
          <h2>Bridge</h2>
          <span className={note}>
            {localSymbol} {routes ? "deposit · L1 → L2" : "withdrawal · L2 → L1"}
          </span>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          {routes ? (
            <label className="grid min-w-0 gap-2 font-medium">
              Destination network
              <select
                className="h-12 w-full min-w-0 rounded-lg border border-line bg-inset px-3"
                value={destination}
                onChange={(event) => {
                  setDestination(event.target.value as BridgeDestination);
                  edit(empty);
                }}
              >
                {Object.entries(routes).map(([id, item]) => (
                  <option key={id} value={id}>
                    {item.name} · {item.chainId}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="grid gap-1 rounded-lg border border-line bg-inset p-4">
              <span className={note}>Destination network</span>
              <strong>
                {route.name} · {route.chainId}
              </strong>
            </div>
          )}
          {pairs.length > 0 && (
            <label className="grid min-w-0 gap-2 font-medium">
              Bridge asset
              <select
                className="h-12 w-full min-w-0 rounded-lg border border-line bg-inset px-3"
                value={input.token}
                onChange={(event) => edit({ ...empty, token: event.target.value })}
              >
                <option value="ETH">ETH</option>
                {pairs.map((pair) => (
                  <option key={pair.symbol} value={pair.symbol}>
                    {pair.l1Symbol === pair.symbol
                      ? pair.symbol
                      : routes
                        ? pair.l1Symbol + " → " + pair.symbol
                        : pair.symbol + " → " + pair.l1Symbol}
                  </option>
                ))}
              </select>
            </label>
          )}
          {l2 === 43111 && token?.symbol === "cbBTC" && (
            <p className={note}>
              Use Hemi Standard Bridge cbBTC at <code className="break-all">{token.l2}</code>. The separate
              OFT version has a different contract.
            </p>
          )}
          {selfDeposit ? (
            <div className="grid gap-2 rounded-lg border border-line p-4">
              <h3 className="font-medium">Deposit to your own account</h3>
              <p className={note}>
                A direct transfer from an externally owned account (EOA) without code credits that same
                address on {route.name}. The Inbox has no recipient field. This preview cannot verify the
                future caller.
              </p>
            </div>
          ) : (
            <Field
              label={level + " recipient"}
              value={input.recipient}
              onChange={(recipient) => edit({ recipient })}
              placeholder="0x…"
            />
          )}
          <Field
            label={action + " amount (" + localSymbol + ")"}
            numeric
            value={input.amount}
            onChange={(amount) => edit({ amount })}
            placeholder="0.0"
          />
          {token && !offline && (
            <div className="grid min-w-0 gap-3 rounded-lg border border-line bg-inset p-4 text-[13px]">
              <h3 className="font-medium">Optional network checks</h3>
              <div className="grid min-w-0 gap-1 break-all text-xs text-muted-foreground">
                <code>{rpcUrls[1]}</code>
                <code>{rpcUrls[l2]}</code>
              </div>
              <label className="flex items-start gap-2 leading-relaxed">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={consent}
                  onChange={(e) => {
                    setConsent(e.target.checked);
                    if (!e.target.checked) {
                      checkController.current?.abort();
                      if (verification.pending) verification.reset();
                      if (estimate.pending || estimate.result) resetFees();
                    }
                  }}
                />
                <span>
                  Allow read-only checks on both networks for this pair.{" "}
                  {retryable && "Fee estimates also share the sender, recipient and amount."}
                </span>
              </label>
              <Button
                type="button"
                variant="outline"
                disabled={!consent || verification.pending || estimate.pending}
                onClick={checkPair}
              >
                {verification.pending ? "Checking pair…" : "Verify token pair"}
              </Button>
              {verification.result && (
                <p role="status" className="text-accent">
                  Token mapping and decimals matched at last check.
                </p>
              )}
              <ErrorNote>{verification.error}</ErrorNote>
              {retryable && (
                <>
                  <Field
                    label="L1 sender for estimate"
                    value={sender}
                    onChange={(value) => {
                      setSender(value);
                      resetFees();
                    }}
                    placeholder="0x…"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!consent || estimate.pending || verification.pending || !!verification.error}
                    onClick={estimateTicket}
                  >
                    {estimate.pending ? "Estimating…" : "Estimate retryable fees"}
                  </Button>
                  <ErrorNote>{estimate.error}</ErrorNote>
                </>
              )}
            </div>
          )}
          {retryable && (
            <fieldset className="grid min-w-0 gap-4 rounded-lg border border-line p-4">
              <legend className="px-1 font-medium">Retryable ticket</legend>
              <p className={note}>
                Fund L2 execution in ETH. Set L1 gas separately in Builder.{" "}
                {offline
                  ? "Enter current limits manually or enable online mode for an estimate."
                  : "Review each limit before using it."}
              </p>
              {estimate.result && (
                <p className="text-accent text-sm" role="status">
                  Estimate applied. Refresh before signing with the same sender.
                </p>
              )}
              <Field
                label="L2 gas limit"
                numeric
                value={fees.gasLimit}
                onChange={(v) => editFees("gasLimit", v)}
              />
              <Field
                label="Max L2 fee per gas (Gwei)"
                numeric
                value={fees.maxFeeGwei}
                onChange={(v) => editFees("maxFeeGwei", v)}
              />
              <Field
                label="Max submission cost (wei)"
                numeric
                value={fees.maxSubmissionCostWei}
                onChange={(v) => editFees("maxSubmissionCostWei", v)}
              />
            </fieldset>
          )}
          {standard && (
            <>
              <Field
                label={"Minimum " + level + " gas"}
                numeric
                value={input.minGasLimit}
                onChange={(minGasLimit) => edit({ minGasLimit })}
              />
              <p className={note}>
                Choose 100,000–1,000,000 gas for {level} message execution. Verify the recipient and allow
                enough gas for delivery. Set the source transaction gas separately in Builder.
              </p>
            </>
          )}
          <p className={note}>
            {routes
              ? "To withdraw to Ethereum, choose the L2 source in the network menu."
              : "The selected L2 determines the Ethereum destination. Set the source in the network menu."}
          </p>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg" disabled={blocked}>
            Preview {action.toLowerCase()} <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label={action + " route"} aria-live="polite">
        <div className="panel-head">
          <h2>{contract}</h2>
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Source">
              {source} · {chainId}
            </Row>
            <Row label="Destination">
              {route.name} · {route.chainId}
            </Row>
            <Row
              label={
                arbToken
                  ? routes
                    ? "L1 router"
                    : "L2 router"
                  : standard
                    ? routes
                      ? "L1 bridge"
                      : "L2 bridge"
                    : selfDeposit
                      ? "L1 Inbox"
                      : "L2 ArbSys"
              }
            >
              <code className="text-xs">{target}</code>
            </Row>
            {token && (
              <>
                <Row label={"L1 " + token.l1Symbol}>
                  <code className="text-xs">{token.l1}</code>
                </Row>
                <Row label={"L2 " + token.symbol}>
                  <code className="text-xs">{token.l2}</code>
                </Row>
                <Row label="Token decimals">{token.decimals}</Row>
                {routes && (
                  <Row label="Approval spender">
                    <code className="text-xs">{arbToken ? arbGateways.l1 : target}</code>
                  </Row>
                )}
                <Row label="Pair check">
                  {verification.result
                    ? "Matched at last check"
                    : verification.error
                      ? "Failed"
                      : verification.pending
                        ? "Checking…"
                        : "Unverified on-chain"}
                </Row>
              </>
            )}
            {draft && (
              <>
                <Row label={level + " recipient"}>
                  {draft.recipient ? (
                    <code className="text-xs">{draft.recipient}</code>
                  ) : (
                    "Direct EOA signer only"
                  )}
                </Row>
                <Row label={action}>
                  {formatUnits(draft.units, draft.pair?.decimals ?? 18)} {localSymbol}
                </Row>
                {retryable && <Row label="Retryable fee cap">{formatEther(draft.tx.value)} ETH</Row>}
                {standard && (
                  <>
                    <Row label={"Minimum " + level + " gas"}>{draft.minGasLimit}</Row>
                    <Row label="Extra data">0x</Row>
                  </>
                )}
              </>
            )}
          </dl>
          <div className="grid gap-2 rounded-lg bg-amber-300/10 p-4 text-[13px] leading-relaxed text-amber-200">
            {selfDeposit ? (
              <p>
                Contracts and indirect callers can credit an aliased L2 address you cannot control. Avoid
                Safes, forwarders and accounts with delegated code. Changing the signer can change who
                receives the ETH.
              </p>
            ) : (
              <p>
                Verify control of the recipient on {route.name}. A contract at the same address can have a
                different owner or reject delivery.
              </p>
            )}
            {retryable && (
              <p>
                Use a direct sender and recipient without contract code. Excess gas refunds go to the L2
                recipient. This ticket has zero L2 call value. Contracts may receive refunds at an aliased
                address. Low limits may require manual redemption.
              </p>
            )}
            {token && token.symbol !== token.l1Symbol && (
              <p>
                This route uses legacy bridged {token.symbol} on L2. Do not substitute native USDC or a
                different token contract.
              </p>
            )}
            {routes ? (
              <p>
                A confirmed L1 transaction alone cannot prove delivery. Check the L2 balance before
                considering a retry.
              </p>
            ) : (
              <p>
                This starts a withdrawal only.{" "}
                {standard
                  ? "Prove the withdrawal on L1, wait for the required proof and finalization periods, then finalize on L1."
                  : "Wait for the assertion to be confirmed after the challenge period. Then execute the withdrawal with a proof through the L1 Outbox."}{" "}
                Allow for delays and separate L1 fees. Check delivery before retrying.
              </p>
            )}
          </div>
          <p className={note}>
            Local preview only. Verify contracts and fees independently.{" "}
            {routes
              ? "For existing withdrawals, use Track & claim."
              : "Save the L2 transaction hash. Tracking switches to the Ethereum parent and clears this form."}
          </p>
          {draft && (
            <>
              {draft.approval && (
                <div className="grid gap-3 rounded-xl border border-line p-4">
                  <p className={note}>
                    Check the L1 allowance in Assets. If needed, approve {String(draft.units)} base units for
                    {arbToken ? "the L1 token gateway" : "this bridge"} in a separate transaction. Revoke any
                    old allowance before replacing it. Return here after confirmation to prepare the deposit.
                  </p>
                  <Button type="button" variant="outline" onClick={() => openBuilder(draft.approval!)}>
                    Open exact approval in builder
                  </Button>
                </div>
              )}
              <code className="break-all text-[13px] text-accent">{draft.signature}</code>
              <CodeOutput text={draft.tx.data} label="Copy calldata" />
              {selfDeposit && (
                <label className="flex cursor-pointer items-start gap-2 text-sm leading-relaxed">
                  <input
                    className="mt-1"
                    type="checkbox"
                    checked={direct}
                    onChange={(event) => setDirect(event.target.checked)}
                  />
                  I will call the Inbox directly from my own EOA without code or delegation. I control that
                  address on {route.name}.
                </label>
              )}
              <Button type="button" disabled={selfDeposit && !direct} onClick={() => openBuilder(draft.tx)}>
                Open {action.toLowerCase()} in builder <ArrowRight />
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
