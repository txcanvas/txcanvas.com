import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  Download,
  Merge,
  RotateCcw,
  ShieldCheck,
  Split,
  WandSparkles,
} from "lucide-react";
import { formatEther, formatUnits } from "viem";
import { MAX_BATCH_ROWS, prepareBatch, type BatchPlan, type DraftChainId } from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { Dialog, DialogContent } from "@txcanvas/ui/dialog";
import { downloadText } from "@/lib/download";
import { message, networks } from "@/lib/ethereum";
import { CodeOutput, ErrorNote, EthMark, Field, Row } from "./common";
import { FeeSummary } from "./transaction-details";
import { SafeExport } from "./safe-export";

const blank = {
  collect: false,
  token: false,
  contract: "",
  decimals: "",
  csv: "",
  destination: "",
  startNonce: "",
  gasLimit: "",
  maxFeeGwei: "",
  priorityFeeGwei: "",
};

function build(draft: typeof blank, chainId: DraftChainId) {
  const {
    token,
    contract,
    decimals,
    csv,
    destination,
    startNonce,
    gasLimit,
    maxFeeGwei,
    priorityFeeGwei,
  } = draft;
  if (token && !/^\d{1,3}$/.test(decimals)) throw new Error("Enter the verified token decimals.");
  return prepareBatch({
    chainId,
    csv,
    token: token ? { address: contract, decimals: Number(decimals) } : undefined,
    fees: { gasLimit, maxFeeGwei, priorityFeeGwei },
    ...(draft.collect ? { mode: "collect", destination } : { mode: "distribute", startNonce }),
  });
}

function example({ collect, token }: typeof blank) {
  const first = "0x" + "1".repeat(40);
  const second = "0x" + "2".repeat(40);
  return {
    collect,
    token,
    csv: collect ? first + ",0.25,7\n" + second + ",0.5,0" : first + ",0.25\n" + second + ",0.5",
    destination: collect ? "0x" + "3".repeat(40) : "",
    startNonce: collect ? "" : "7",
    contract: token ? "0x" + "4".repeat(40) : "",
    decimals: token ? "6" : "",
    gasLimit: token ? "80000" : "21000",
    maxFeeGwei: "30",
    priorityFeeGwei: "1.5",
  };
}

function download(plan: BatchPlan, kind: "json" | "hex", index?: number) {
  const many = index === undefined;
  const text = many ? (kind === "json" ? plan.json : plan.hexLines) : plan.items[index][kind];
  const suffix = many ? "all" : String(index + 1).padStart(3, "0");
  const filename =
    ["txcanvas", networks[plan.chainId].short.toLowerCase(), plan.mode, "unsigned", suffix].join("-") +
    (many && kind === "hex" ? ".hex.txt" : "." + kind);
  downloadText(filename, text);
}

function Downloads({ plan, index }: { plan: BatchPlan; index?: number }) {
  return (
    <div className="grid grid-cols-2 gap-2 max-[390px]:grid-cols-1">
      {(["json", "hex"] as const).map((kind) => (
        <Button
          key={kind}
          type="button"
          className="px-2"
          variant={kind === "json" ? "default" : "outline"}
          onClick={() => download(plan, kind, index)}
        >
          <Download /> {index === undefined ? "All " : "Download "}
          {kind.toUpperCase()}
        </Button>
      ))}
    </div>
  );
}

function ItemReview({ plan, index }: { plan: BatchPlan; index: number }) {
  const [kind, setKind] = useState<"json" | "hex">("json");
  const item = plan.items[index];
  const { tx, source, recipient, amount, fees, maxGasCost } = item;
  return (
    <DialogContent
      title={"Transaction " + (index + 1) + " of " + plan.items.length}
      description={networks[plan.chainId].name + " · " + plan.chainId + " · Unsigned EIP-1559"}
      className="max-w-2xl max-sm:p-4"
    >
      <dl className="grid gap-2 text-[13px]">
        {source && (
          <Row label="Source (review only)">
            <code>{source}</code>
          </Row>
        )}
        <Row label="Recipient">
          <code>{recipient}</code>
        </Row>
        {tx.data !== "0x" && (
          <>
            <Row label="Token contract">
              <code>{tx.to}</code>
            </Row>
            <Row label="Token amount">
              {formatUnits(amount, plan.decimals)} ({amount.toString()} base units)
            </Row>
          </>
        )}
        <Row label="Native value">{formatEther(tx.value)} ETH</Row>
      </dl>
      <div className="my-4 border-y border-line py-4">
        <FeeSummary fees={fees} value={tx.value} maxGasCost={maxGasCost} />
      </div>
      <div role="group" aria-label="File format" className="mb-3 flex gap-2">
        {(["json", "hex"] as const).map((format) => (
          <Button
            key={format}
            type="button"
            size="sm"
            aria-pressed={kind === format}
            variant={kind === format ? "outline" : "ghost"}
            onClick={() => setKind(format)}
          >
            {format.toUpperCase()}
          </Button>
        ))}
      </div>
      <CodeOutput key={kind} text={item[kind]} label={"Copy " + kind.toUpperCase()} />
      <div className="sticky -bottom-6 -mb-6 mt-3 border-t border-line bg-card py-4 max-sm:-bottom-4 max-sm:-mb-4">
        <Downloads plan={plan} index={index} />
      </div>
    </DialogContent>
  );
}

function BatchReview({ plan }: { plan: BatchPlan }) {
  const [selected, setSelected] = useState<number>();
  const { items, decimals, mode, chainId, maxGasCost, totalAmount } = plan;
  const token = items[0].tx.data !== "0x";
  const collect = mode === "collect";
  const amount = (units: bigint) => formatUnits(units, decimals) + (token ? " tokens" : " ETH");
  return (
    <>
      <dl className="grid gap-3">
        {token && (
          <>
            <Row label="Token contract">
              <code className="text-xs">{items[0].tx.to}</code>
            </Row>
            <Row label="Token decimals">{decimals}</Row>
          </>
        )}
        {collect && (
          <Row label="Destination">
            <code className="text-xs">{items[0].recipient}</code>
          </Row>
        )}
        <Row label="Total amount">{amount(totalAmount)}</Row>
        <Row label="Maximum gas cost">{formatEther(maxGasCost)} ETH</Row>
        {!token && <Row label="Total with max gas">{formatEther(totalAmount + maxGasCost)} ETH</Row>}
      </dl>
      <div className="grid min-w-0 gap-2">
        <h3 className="font-medium">
          {items.length} unsigned {items.length === 1 ? "transaction" : "transactions"}
        </h3>
        <ol className="max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-inset">
          {items.map((item, index) => (
            <li key={item.line}>
              <button
                type="button"
                onClick={() => setSelected(index)}
                aria-label={"Review transaction " + (index + 1)}
                className="flex w-full items-center gap-2 px-3.5 py-3 text-left hover:bg-raised focus-visible:outline-offset-[-3px]"
              >
                <span className="grid min-w-0 flex-1 gap-1">
                  <span className="flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
                    <span>
                      #{index + 1} · Line {item.line}
                    </span>
                    <span>Nonce {item.fees.nonce}</span>
                  </span>
                  <span className="break-all font-medium">{amount(item.amount)}</span>
                  <span className="break-all font-mono text-xs text-muted-foreground">
                    {item.source ? "From " + item.source : "To " + item.recipient}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-accent" />
              </button>
            </li>
          ))}
        </ol>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Open a row to check its bytes or download one file. All JSON contains an array. All HEX
          contains one transaction per line.
        </p>
        {collect && (
          <p className="text-[13px] leading-relaxed text-amber-200">
            Source addresses are for review only. Match each file to its signer by row order. Identical
            unsigned bytes can belong to different accounts.
          </p>
        )}
      </div>
      <Downloads plan={plan} />
      {!collect && <SafeExport chainId={chainId} transactions={items.map(({ tx }) => tx)} />}
      <Dialog
        open={selected !== undefined}
        onOpenChange={(open) => {
          if (!open) setSelected(undefined);
        }}
      >
        {selected !== undefined && <ItemReview plan={plan} index={selected} />}
      </Dialog>
    </>
  );
}

export function BatchTool({ chainId }: { chainId: DraftChainId }) {
  const [draft, setDraft] = useState(blank);
  const [plan, setPlan] = useState<BatchPlan>();
  const [error, setError] = useState("");
  const preview = useRef<HTMLElement>(null);
  const { collect, token } = draft;
  useEffect(() => {
    if (plan) {
      preview.current?.focus({ preventScroll: true });
      preview.current?.scrollIntoView({ block: "nearest" });
    }
  }, [plan]);
  function change(next: Partial<typeof blank>) {
    setPlan(undefined);
    setError("");
    setDraft((current) => ({ ...current, ...next }));
  }
  function review() {
    try {
      setPlan(build(draft, chainId));
      setError("");
    } catch (cause) {
      setPlan(undefined);
      setError(message(cause));
    }
  }
  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          review();
        }}
      >
        <div className="panel-head">
          <h2>Batch</h2>
          <div
            role="group"
            aria-label="Asset type"
            className="flex rounded-[9px] border border-line/70 bg-inset p-[3px]"
          >
            {["ETH", "ERC-20"].map((asset, i) => (
              <button
                key={asset}
                type="button"
                aria-pressed={token === !!i}
                onClick={() => {
                  if (token !== !!i) change({ ...blank, collect, token: !!i });
                }}
                className="h-7 rounded-md px-4 text-[13px] font-medium text-muted-foreground hover:text-white aria-pressed:bg-[#2a3142] aria-pressed:text-white"
              >
                {asset}
              </button>
            ))}
          </div>
        </div>
        <div className="panel-body grid gap-5">
          <div className="grid gap-2">
            <div role="group" aria-label="Batch direction" className="grid grid-cols-2 gap-2">
              {[
                { label: "Distribute", Icon: Split },
                { label: "Collect", Icon: Merge },
              ].map(({ label, Icon }, i) => (
                <Button
                  key={label}
                  type="button"
                  variant="outline"
                  aria-pressed={collect === !!i}
                  className="px-2 aria-pressed:border-primary aria-pressed:bg-[#172344] aria-pressed:text-accent"
                  onClick={() => {
                    if (collect !== !!i)
                      change({ collect: !!i, csv: "", destination: "", startNonce: "" });
                  }}
                >
                  <Icon /> {label}
                </Button>
              ))}
            </div>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              {collect
                ? "Move a specified amount from each source to one destination. Each source needs its own nonce."
                : "One sender, multiple recipients. Nonces increase by one in row order."}
            </p>
          </div>
          {token && (
            <>
              <Field
                label="Token contract"
                value={draft.contract}
                onChange={(contract) => change({ contract, decimals: "" })}
                placeholder="0x…"
              />
              <Field
                label="Token decimals"
                value={draft.decimals}
                onChange={(decimals) => change({ decimals })}
                placeholder="Enter verified decimals"
              />
            </>
          )}
          {collect && (
            <Field
              label="Destination address"
              value={draft.destination}
              onChange={(destination) => change({ destination })}
              placeholder="0x…"
            />
          )}
          <div className="grid min-w-0 gap-2">
            <Field
              multiline
              label={collect ? "Sources (CSV)" : "Recipients (CSV)"}
              value={draft.csv}
              onChange={(csv) => change({ csv })}
              labelAction={
                <Button type="button" variant="link" size="sm" onClick={() => change(example(draft))}>
                  <WandSparkles /> Use example
                </Button>
              }
              placeholder={
                collect
                  ? "source,amount,nonce\n0x…,0.25,7\n0x…,0.5,0"
                  : "recipient,amount\n0x…,0.25\n0x…,0.5"
              }
            />
            <p className="text-xs leading-5 text-muted-foreground">
              Paste {collect ? "source, amount, nonce" : "recipient, amount"} per line. Use commas or
              tabs and up to {MAX_BATCH_ROWS} unique addresses.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4 max-[440px]:grid-cols-1">
            {!collect && (
              <Field
                label="Starting nonce"
                numeric
                value={draft.startNonce}
                onChange={(startNonce) => change({ startNonce })}
                placeholder="Next nonce"
              />
            )}
            <div className={collect ? "col-span-full" : undefined}>
              <Field
                label="Gas limit"
                numeric
                value={draft.gasLimit}
                onChange={(gasLimit) => change({ gasLimit })}
                placeholder="Per transfer"
              />
            </div>
            <Field
              label="Max fee (Gwei)"
              numeric
              value={draft.maxFeeGwei}
              onChange={(maxFeeGwei) => change({ maxFeeGwei })}
              placeholder="Per gas"
            />
            <Field
              label="Priority fee (Gwei)"
              numeric
              value={draft.priorityFeeGwei}
              onChange={(priorityFeeGwei) => change({ priorityFeeGwei })}
              placeholder="Per gas"
            />
          </div>
          <ErrorNote>{error}</ErrorNote>
          <div className="flex items-center gap-3">
            <Button type="button" variant="ghost" className="px-2" onClick={() => change(blank)}>
              <RotateCcw /> Reset
            </Button>
            <Button type="submit" size="lg" className="flex-1 px-2">
              Review batch <ArrowRight />
            </Button>
          </div>
        </div>
      </form>
      <section ref={preview} tabIndex={-1} className="panel" aria-label="Batch preview">
        <div className="panel-head">
          <h2>Batch preview</h2>
        </div>
        <div className="panel-body grid gap-5">
          <dl className="grid gap-3">
            <Row label="Network">
              <span className="inline-flex items-center gap-2">
                <EthMark size={17} />
                {networks[chainId].name} · {chainId}
              </span>
            </Row>
            <Row label="Asset">{token ? "ERC-20" : "ETH"}</Row>
          </dl>
          {plan ? (
            <BatchReview plan={plan} />
          ) : (
            <p className="rounded-lg border border-dashed border-line p-5 leading-relaxed text-muted-foreground">
              Review the batch to see each transfer, the total amount and maximum gas cost. Each row
              creates a separate unsigned EIP-1559 transaction.
            </p>
          )}
          <div className="flex items-start gap-2.5 rounded-lg bg-[#172526] px-3.5 py-3 text-[13px] leading-relaxed text-[#9dd9c9]">
            <ShieldCheck className="mt-0.5 size-[17px] shrink-0 text-[#68d9b1]" />
            Batch exports are unsigned. Check balances, nonces and gas settings independently.
          </div>
        </div>
      </section>
    </div>
  );
}
