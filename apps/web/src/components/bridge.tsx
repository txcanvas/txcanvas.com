import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { formatEther } from "viem";
import {
  BRIDGE_ROUTES,
  bridgeWithdrawalRoute,
  buildBridgeDeposit,
  buildBridgeWithdrawal,
  isBridgeDepositSource,
  type BridgeDestination,
  type Transaction,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { message } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, ErrorNote, Field, Row } from "./common";

const empty = { recipient: "", amount: "", minGasLimit: "200000" };
const note = "text-[13px] leading-relaxed text-muted-foreground";

export function Bridge({ openBuilder }: { openBuilder: (draft: Transaction) => void }) {
  const { chainId, name } = useNetwork();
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
  const selfDeposit = !standard && Boolean(routes);
  const contract = standard ? "Standard Bridge" : selfDeposit ? "Arbitrum Inbox" : "ArbSys";

  function edit(fields: Partial<typeof empty>) {
    setInput((prev) => ({ ...prev, ...fields }));
    setDraft(undefined);
    setDirect(false);
    setError("");
  }

  function preview() {
    try {
      const fields = { chainId, ...input, minGasLimit: standard ? input.minGasLimit : "" };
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
          <span className={note}>{routes ? "ETH deposit · L1 → L2" : "ETH withdrawal · L2 → L1"}</span>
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
            label={action + " amount (ETH)"}
            numeric
            value={input.amount}
            onChange={(amount) => edit({ amount })}
            placeholder="0.0"
          />
          {standard && (
            <>
              <Field
                label={"Minimum " + level + " gas"}
                numeric
                value={input.minGasLimit}
                onChange={(minGasLimit) => edit({ minGasLimit })}
              />
              <p className={note}>
                Choose 100,000–1,000,000 gas for {level} message execution. Verify the recipient can accept
                ETH with this gas. Set the source transaction gas separately in Builder.
              </p>
            </>
          )}
          <p className={note}>
            {routes
              ? "To withdraw to Ethereum, choose the L2 source in the network menu."
              : "The selected L2 determines the Ethereum destination. Set the source in the network menu."}
          </p>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg">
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
              label={standard ? (routes ? "L1 bridge" : "L2 bridge") : selfDeposit ? "L1 Inbox" : "L2 ArbSys"}
            >
              <code className="text-xs">{route.bridge}</code>
            </Row>
            {draft && (
              <>
                <Row label={level + " recipient"}>
                  {draft.recipient ? (
                    <code className="text-xs">{draft.recipient}</code>
                  ) : (
                    "Direct EOA signer only"
                  )}
                </Row>
                <Row label={action}>{formatEther(draft.tx.value)} ETH</Row>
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
                different owner or reject ETH.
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
            Local preview only. Verify the contract, availability and fees independently. TxCanvas does not
            track transfers or complete claims.
          </p>
          {draft && (
            <>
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
