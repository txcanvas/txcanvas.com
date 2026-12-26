import { useState } from "react";
import { useConnection } from "wagmi";
import { formatEther, formatGwei } from "viem";
import { Layer2FeeNote } from "./transaction-details";
import { useNetwork } from "@/lib/network";
import { Diagnostics } from "./diagnostics";
import {
  ArrowRight,
  ChevronDown,
  Code2,
  Fuel,
  Play,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import {
  buildTransaction,
  buildTransfer,
  parseAddress,
  serializeTransaction,
  type DraftChainId,
  type Transaction,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { Dialog } from "@txcanvas/ui/dialog";
import { cn } from "@txcanvas/ui";
import { message, networks, shorten, type RecordResult } from "@/lib/ethereum";
import { CodeOutput, ErrorNote, EthMark, Field, Row, useRequest } from "./common";
import { Review } from "./review";

type Client = ReturnType<typeof useNetwork>["rpc"];
type Simulation = Awaited<ReturnType<Client["simulate"]>>;
type Token = Awaited<ReturnType<Client["getToken"]>>;
const blank = { recipient: "", amount: "", data: "", sender: "", token: "", decimals: "" };

function build(draft: typeof blank, builder: boolean, erc20: boolean) {
  const { recipient, amount, data, token, decimals } = draft;
  if (builder) return buildTransaction({ to: recipient, value: amount, data });
  if (erc20 && !/^\d{1,3}$/.test(decimals))
    throw new Error("Enter the number of decimals used by this token.");
  return buildTransfer({
    recipient,
    amount,
    token: erc20 ? { address: token, decimals: Number(decimals) } : undefined,
  });
}

function Preview({
  chainId,
  tx,
  sender,
  simulation,
  tokenAmount,
  recipient,
}: {
  chainId: DraftChainId;
  tx?: Transaction;
  sender?: string;
  simulation?: Simulation;
  tokenAmount?: string;
  recipient: string;
}) {
  const [json, setJson] = useState(false);
  const { offline } = useNetwork();
  return (
    <section className="panel flex flex-col" aria-label="Transaction preview">
      <div className="panel-head">
        <h2>Transaction preview</h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={json}
          onClick={() => setJson(!json)}
          className={cn("font-mono text-xs", json && "border-primary/50 text-accent")}
        >
          <Code2 />
          JSON
        </Button>
      </div>
      <div className="panel-body flex flex-1 flex-col gap-5">
        {json ? (
          tx ? (
            <CodeOutput text={serializeTransaction(tx, chainId)} label="Copy JSON" />
          ) : (
            <p className="rounded-lg border border-dashed border-line p-6 leading-relaxed text-muted-foreground">
              Complete the transaction fields to preview the unsigned JSON.
            </p>
          )
        ) : (
          <>
            <dl className="grid gap-5">
              <Row label="Network">
                <span className="inline-flex items-center gap-2">
                  <EthMark size={17} />
                  {networks[chainId].name}
                </span>
              </Row>
              {offline ? (
                <Row label="Chain ID">{chainId}</Row>
              ) : (
                <Row label="From">
                  {sender ? (
                    <span className="font-mono" title={sender}>
                      {shorten(sender)}
                    </span>
                  ) : (
                    <span className="font-normal text-muted-foreground">Not connected</span>
                  )}
                </Row>
              )}
              <Row label={tokenAmount ? "Token contract" : "To"}>
                {tx ? (
                  <span className="font-mono" title={tx.to}>
                    {shorten(tx.to)}
                  </span>
                ) : (
                  "—"
                )}
              </Row>
              {tokenAmount && tx && (
                <Row label="Recipient">
                  <span className="font-mono" title={recipient}>
                    {shorten(recipient)}
                  </span>
                </Row>
              )}
              <Row label="Amount">{tx ? tokenAmount || formatEther(tx.value) + " ETH" : "—"}</Row>
              {tx && tx.data !== "0x" && (
                <Row label="Calldata">
                  <span className="font-mono">{shorten(tx.data)}</span>
                </Row>
              )}
            </dl>
            {offline ? (
              <div className="border-t border-line/75 pt-5">
                <p className="font-medium">Unsigned EIP-1559 file</p>
                <p className="mt-1.5 leading-relaxed text-muted-foreground">
                  Review the draft, enter the nonce and fees, then download JSON or HEX for an external
                  signer.
                </p>
              </div>
            ) : (
              <dl className="grid gap-4 border-t border-line/75 pt-5">
                <Row
                  label={
                    <span className="inline-flex items-center gap-2">
                      <Fuel size={16} />
                      Estimated gas
                    </span>
                  }
                >
                  {simulation ? simulation.gas.toLocaleString("en-US") : "—"}
                </Row>
                <Row label="Estimated fee">{simulation ? formatEther(simulation.fee) + " ETH" : "—"}</Row>
              </dl>
            )}
          </>
        )}
        {simulation && (
          <div role="status" className="grid min-w-0 gap-2 text-[13px]">
            <Layer2FeeNote chainId={chainId} />
            <p>Call completed at {formatGwei(simulation.gasPrice)} Gwei per gas.</p>
            <p className="font-mono break-all">Result: {simulation.result}</p>
            {tokenAmount && /^0x0{64}$/.test(simulation.result) && (
              <ErrorNote>The token returned false.</ErrorNote>
            )}
            <p className="text-muted-foreground">A call result does not confirm a transfer.</p>
          </div>
        )}
        {!offline && tx && <Diagnostics tx={tx} sender={sender} />}
        <div className="mt-auto flex items-center gap-2.5 rounded-lg bg-[#172526] px-3.5 py-3 text-[13px] text-[#9dd9c9]">
          <ShieldCheck className="size-[17px] shrink-0 text-[#68d9b1]" />
          {offline
            ? "Offline only. No RPC, signing or broadcasting."
            : "Review first. Signing and broadcasting are separate steps."}
        </div>
      </div>
    </section>
  );
}

export function TransactionTool({
  chainId,
  builder,
  initialData,
  openMultisig,
  openBroadcast,
  record,
}: {
  chainId: DraftChainId;
  builder: boolean;
  initialData: string | Transaction;
  openMultisig: (draft: Transaction) => void;
  openBroadcast: (raw: string) => void;
  record: RecordResult;
}) {
  const connection = useConnection();
  const { offline, rpc, name } = useNetwork();
  const address = offline ? undefined : connection.address;
  const walletChain = offline ? undefined : connection.chainId;
  const [draft, setDraft] = useState(() =>
    typeof initialData === "string"
      ? { ...blank, data: initialData }
      : {
          ...blank,
          data: initialData.data,
          recipient: initialData.to,
          amount: formatEther(initialData.value),
        },
  );
  const [erc20, setErc20] = useState(false);
  const [settings, setSettings] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [review, setReview] = useState(false);
  const token = useRequest<Token>();
  const simulation = useRequest<Simulation>();
  const [account, setAccount] = useState({ address, walletChain });
  if (account.address !== address || account.walletChain !== walletChain) {
    setAccount({ address, walletChain });
    simulation.reset();
    setReview(false);
  }
  const sender = draft.sender.trim() || address;
  const symbol = erc20 ? token.result?.symbol || "tokens" : "ETH";
  const tokenAmount = erc20 ? draft.amount + " " + symbol : undefined;
  let tx: Transaction | undefined;
  let error = "";
  try {
    tx = build(draft, builder, erc20);
  } catch (cause) {
    error = message(cause);
  }

  function change(next: Partial<typeof draft>) {
    setReview(false);
    if ("token" in next || "decimals" in next) token.reset();
    setDraft((prev) => ({ ...prev, ...next }));
    setSubmitted(false);
    simulation.reset();
  }

  async function lookup() {
    if (offline) return;
    // A failed refresh must not leave the previous precision in the draft.
    change({ decimals: "" });
    const result = await token.run(() => rpc.getToken(draft.token));
    if (result) {
      setDraft((prev) => ({ ...prev, decimals: String(result.decimals) }));
      simulation.reset();
    }
  }

  function inspect() {
    setSubmitted(true);
    if (!tx) return;
    record(
      builder ? "Custom transaction" : erc20 ? "ERC-20 transfer" : "ETH transfer",
      serializeTransaction(tx, chainId),
    );
    setReview(true);
  }

  function simulate() {
    if (offline) return;
    setSubmitted(true);
    if (!tx) return;
    const transaction = tx;
    simulation.run(async () => {
      if (sender) parseAddress(sender);
      return rpc.simulate(transaction, sender);
    });
  }

  return (
    <div className="workspace">
      <form
        className="panel flex flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          inspect();
        }}
      >
        <div className="panel-head">
          <h2>{builder ? "Transaction builder" : "Transfer"}</h2>
          {!builder ? (
            <div
              role="group"
              aria-label="Asset type"
              className="flex rounded-[9px] border border-line/70 bg-inset p-[3px]"
            >
              {["ETH", "ERC-20"].map((asset, i) => (
                <button
                  key={asset}
                  type="button"
                  aria-pressed={erc20 === !!i}
                  onClick={() => {
                    if (erc20 === !!i) return;
                    setErc20(!!i);
                    change({ amount: "", token: "", decimals: "" });
                  }}
                  className="h-7 rounded-md px-4 text-[13px] font-medium text-muted-foreground hover:text-white aria-pressed:bg-[#2a3142] aria-pressed:text-white"
                >
                  {asset}
                </button>
              ))}
            </div>
          ) : (
            <Button type="button" size="sm" variant="ghost" onClick={() => change(blank)}>
              <RotateCcw />
              Reset
            </Button>
          )}
        </div>
        <div className="panel-body flex flex-1 flex-col gap-[22px]">
          {erc20 && (
            <>
              <Field
                label="Token contract"
                value={draft.token}
                onChange={(token) => change({ token, decimals: "" })}
                placeholder="0x…"
                suffix={
                  !offline && (
                    <Button type="button" variant="link" size="sm" disabled={token.pending} onClick={lookup}>
                      {token.pending ? "Looking up…" : "Look up"}
                    </Button>
                  )
                }
              />
              <ErrorNote>{token.error}</ErrorNote>
              <Field
                label="Token decimals"
                value={draft.decimals}
                onChange={(decimals) => change({ decimals })}
                placeholder={
                  offline ? "Enter verified mainnet decimals" : "Enter decimals or look up the token"
                }
              />
            </>
          )}
          <Field
            label={builder ? "Destination address" : "Recipient address"}
            value={draft.recipient}
            paste
            onChange={(recipient) => change({ recipient })}
            placeholder="0x…"
          />
          <Field
            label={builder ? "Value" : "Amount"}
            value={draft.amount}
            onChange={(amount) => change({ amount })}
            numeric
            placeholder="0.00"
            suffix={
              <span className="mr-4 flex max-w-32 items-center gap-2 font-medium">
                {!erc20 && <EthMark />}
                <span className="truncate">{symbol}</span>
              </span>
            }
          />
          {builder && (
            <Field
              label="Calldata"
              multiline
              value={draft.data}
              onChange={(data) => change({ data })}
              placeholder="0x"
            />
          )}
          <div className="flex items-center justify-between">
            {offline ? (
              <span className="flex items-center gap-2 text-[13px] text-amber-200">
                <EthMark size={16} />
                {name} · Offline
              </span>
            ) : (
              <button
                type="button"
                className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-white"
                aria-expanded={settings}
                onClick={() => setSettings(!settings)}
              >
                <SlidersHorizontal size={16} />
                Simulation settings
                <ChevronDown className={cn("size-4", settings && "rotate-180")} />
              </button>
            )}
            {!builder && (
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-white"
                onClick={() => {
                  change(blank);
                  setSettings(false);
                }}
              >
                <RotateCcw size={14} />
                Reset
              </button>
            )}
          </div>
          {settings && (
            <div className="grid gap-2">
              <Field
                label="Sender address"
                value={draft.sender}
                onChange={(sender) => change({ sender })}
                placeholder={address || "Optional 0x…"}
              />
              <p className="text-xs leading-5 text-muted-foreground">
                The {name} RPC receives the draft and sender when you simulate or request a fee estimate.
              </p>
            </div>
          )}
          {!settings && draft.sender && (
            <p className="text-xs break-all text-accent">Sender override: {draft.sender}</p>
          )}
          <ErrorNote>{(submitted && error) || simulation.error}</ErrorNote>
          <div
            className={cn(
              "mt-auto grid gap-3 pt-1",
              !offline && "grid-cols-[1fr_1.55fr] max-[425px]:grid-cols-1",
            )}
          >
            {!offline && (
              <Button
                size="lg"
                variant="outline"
                type="button"
                disabled={simulation.pending || token.pending}
                onClick={simulate}
              >
                <Play />
                {simulation.pending ? "Simulating…" : "Simulate"}
              </Button>
            )}
            <Button type="submit" size="lg" disabled={token.pending}>
              Review transaction <ArrowRight className="size-[18px]" />
            </Button>
          </div>
        </div>
      </form>
      <Preview
        chainId={chainId}
        tx={tx}
        sender={sender}
        simulation={simulation.result}
        tokenAmount={tokenAmount}
        recipient={draft.recipient}
      />
      <Dialog open={review} onOpenChange={setReview}>
        {review && tx && (
          <Review
            tx={tx}
            chainId={chainId}
            sender={sender}
            openBroadcast={openBroadcast}
            openMultisig={openMultisig}
            token={
              erc20
                ? {
                    recipient: parseAddress(draft.recipient),
                    amount: draft.amount + " " + symbol,
                    decimals: draft.decimals,
                  }
                : undefined
            }
          />
        )}
      </Dialog>
    </div>
  );
}
