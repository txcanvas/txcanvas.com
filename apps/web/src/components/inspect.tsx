import { useState } from "react";
import { FileSearch, FileUp, Files, Plus, RotateCcw, ShieldCheck, WandSparkles, X } from "lucide-react";
import { formatEther } from "viem";
import {
  MAX_SIGNING_FILE_BYTES,
  buildTransfer,
  inspectSigningFile,
  prepareSigningFile,
  type DraftChainId,
  type InspectedFile,
} from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { cn } from "@txcanvas/ui";
import { message, networks } from "@/lib/ethereum";
import { CopyButton, ErrorNote, EthMark, Field, Row, useRequest } from "./common";
import { CalldataSummary, FeeSummary } from "./transaction-details";

type Source = string | File;

async function readSource(source: Source, label: string) {
  try {
    if (typeof source === "string") {
      if (!source.trim()) throw new Error("Choose a file or paste its contents.");
      return inspectSigningFile(source);
    }
    if (source.size > MAX_SIGNING_FILE_BYTES) throw new Error("Choose a file up to 4 MiB.");
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await source.arrayBuffer());
    } catch {
      throw new Error("Unable to read file as UTF-8 text.");
    }
    return inspectSigningFile(text);
  } catch (cause) {
    throw new Error(label + " — " + message(cause));
  }
}

function SourceField({
  label,
  value,
  change,
}: {
  label: string;
  value: Source;
  change: (source: Source) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const selected = typeof value !== "string";
  function choose(files: FileList | null) {
    if (!files?.length) return;
    const file = files[0];
    if (files.length !== 1 || file.size > MAX_SIGNING_FILE_BYTES) {
      change("");
      setError(files.length !== 1 ? "Drop one file at a time." : "Choose a file up to 4 MiB.");
      return;
    }
    setError("");
    change(file);
  }
  return (
    <div className="grid gap-3">
      <label
        className={cn(
          "flex min-h-24 min-w-0 cursor-pointer items-center gap-4 rounded-xl border border-dashed bg-inset p-4 transition-colors hover:border-accent focus-within:ring-2 focus-within:ring-accent",
          dragging ? "border-accent bg-primary/10" : "border-[#434e66]",
        )}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          choose(event.dataTransfer.files);
        }}
      >
        <input
          type="file"
          aria-label={"Choose " + label}
          className="sr-only"
          accept=".json,.hex,.txt,application/json,text/plain"
          onChange={(event) => {
            choose(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
        <FileUp className="size-6 shrink-0 text-accent" />
        <span className="grid min-w-0 gap-1">
          <span className="font-medium [overflow-wrap:anywhere]">
            {selected ? <bdi>{value.name}</bdi> : "Drop a file or choose from device"}
          </span>
          <span className="text-xs text-muted-foreground">
            {selected ? label + " · Click to replace" : "Unsigned JSON or HEX · Up to 4 MiB"}
          </span>
        </span>
      </label>
      <ErrorNote>{error}</ErrorNote>
      {selected ? (
        <button
          type="button"
          className="justify-self-start text-[13px] text-accent"
          onClick={() => change("")}
        >
          Remove file
        </button>
      ) : (
        <Field
          label={label + " contents"}
          multiline
          value={value}
          onChange={(text) => {
            setError("");
            change(text);
          }}
          placeholder="Or paste unsigned JSON or 0x02…"
        />
      )}
    </div>
  );
}

function Differences({ a, b }: { a: InspectedFile; b: InspectedFile }) {
  const fields: [string, string, string][] = [
    ["Chain ID", String(a.chainId), String(b.chainId)],
    ["Destination", a.tx.to, b.tx.to],
    ["Native value", formatEther(a.tx.value) + " ETH", formatEther(b.tx.value) + " ETH"],
    ["Calldata", a.tx.data.toLowerCase(), b.tx.data.toLowerCase()],
    ["Nonce", a.fees.nonce, b.fees.nonce],
    ["Gas limit", a.fees.gasLimit, b.fees.gasLimit],
    ["Max fee per gas", a.fees.maxFeeGwei + " Gwei", b.fees.maxFeeGwei + " Gwei"],
    ["Priority fee per gas", a.fees.priorityFeeGwei + " Gwei", b.fees.priorityFeeGwei + " Gwei"],
  ];
  const changed = fields.filter(([, left, right]) => left !== right);
  return (
    <>
      <strong>Transactions differ</strong>
      <p>{changed.map(([label]) => label).join(", ")}</p>
      <details className="mt-1 text-[13px]">
        <summary>Show changed values</summary>
        {changed.map(([label, left, right]) => {
          // Show the first changed byte even if the call lengths and selectors agree.
          if (label === "Calldata") {
            let offset = 2;
            while (offset < left.length && left[offset] === right[offset]) offset++;
            const byte = Math.floor(offset / 2);
            const at = (value: string) =>
              value.length > byte * 2 ? "0x" + value.slice(byte * 2, byte * 2 + 2) : "End of data";
            left = at(left);
            right = at(right);
            label = "Calldata · First difference at byte " + byte;
          }
          return (
            <div key={label} className="mt-2 border-t border-amber-200/20 pt-2 text-foreground">
              <p className="mb-1">{label}</p>
              <dl>
                <Row label="File A">{left}</Row>
                <Row label="File B">{right}</Row>
              </dl>
            </div>
          );
        })}
      </details>
    </>
  );
}

function Report({ files, chainId }: { files: InspectedFile[]; chainId: DraftChainId }) {
  const [index, setIndex] = useState(0);
  const file = files[index];
  const [first, second] = files;
  const match = second && first.hex.toLowerCase() === second.hex.toLowerCase();
  const { tx, fees, maxGasCost } = file;
  return (
    <div className="grid min-w-0 gap-5">
      {second && (
        <>
          <div
            role="status"
            className={cn(
              "rounded-lg px-4 py-3 leading-relaxed",
              match ? "bg-[#172526] text-[#9dd9c9]" : "bg-amber-300/10 text-amber-200",
            )}
          >
            {match ? (
              "Both files encode the same unsigned transaction."
            ) : (
              <Differences a={first} b={second} />
            )}
          </div>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="File to display">
            {files.map((item, i) => (
              <Button
                type="button"
                key={i}
                variant={index === i ? "outline" : "ghost"}
                aria-pressed={index === i}
                onClick={() => setIndex(i)}
              >
                File {i === 0 ? "A" : "B"} · {item.format.toUpperCase()}
              </Button>
            ))}
          </div>
        </>
      )}
      {file.chainId !== chainId && (
        <p role="alert" className="rounded-lg bg-amber-300/10 p-3 text-[13px] leading-relaxed text-amber-200">
          Network mismatch. This file targets {networks[file.chainId].name}. The workbench is on{" "}
          {networks[chainId].short}.
        </p>
      )}
      <dl className="grid gap-3.5">
        <Row label="File network">
          <span className="inline-flex items-center gap-2">
            <EthMark size={16} />
            {networks[file.chainId].name} · {file.chainId}
          </span>
        </Row>
        <Row label="Format">{file.format.toUpperCase()} · EIP-1559</Row>
        <Row label="To">
          <span className="font-mono text-xs">{tx.to}</span>
        </Row>
        <Row label="Native value">{formatEther(tx.value)} ETH</Row>
        <Row label="Calldata">{(tx.data.length - 2) / 2} bytes</Row>
        {tx.data !== "0x" && (
          <Row label="Selector">
            <span className="mr-2 font-mono text-xs">
              {tx.data.length >= 10 ? tx.data.slice(0, 10) : "—"}
            </span>
            <CopyButton key={index} text={tx.data} label="Copy data" />
          </Row>
        )}
      </dl>
      <CalldataSummary data={tx.data} tx={tx} />
      <div className="border-t border-line pt-4">
        <FeeSummary chainId={file.chainId} fees={fees} value={tx.value} maxGasCost={maxGasCost} />
      </div>
      <div key={index} className="grid min-w-0 gap-2">
        {(["json", "hex"] as const).map((format) => (
          <details key={format} className="min-w-0 rounded-lg border border-line bg-inset p-3">
            <summary className="text-[13px] font-medium">Canonical {format.toUpperCase()}</summary>
            <textarea
              className="my-3 block w-full resize-y break-all bg-transparent font-mono text-xs leading-5 text-blue-200"
              aria-label={"Canonical " + format.toUpperCase()}
              spellCheck={false}
              readOnly
              rows={7}
              value={file[format]}
            />
            <CopyButton text={file[format]} label={"Copy " + format.toUpperCase()} />
          </details>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        No sender or signature is present. Check the intended account and on-chain state separately.
      </p>
    </div>
  );
}

export function InspectTool({ chainId }: { chainId: DraftChainId }) {
  const [first, setFirst] = useState<Source>("");
  const [second, setSecond] = useState<Source | null>(null);
  const [version, setVersion] = useState(0);
  const review = useRequest<InspectedFile[]>();
  const compare = second !== null;

  function reset(example = false) {
    review.reset();
    setVersion((v) => v + 1);
    setSecond(null);
    if (!example) return setFirst("");
    const sample = prepareSigningFile(
      buildTransfer({
        recipient: "0x1111111111111111111111111111111111111111",
        amount: "1.25",
        token: { address: "0x2222222222222222222222222222222222222222", decimals: 6 },
      }),
      chainId,
      { nonce: "7", gasLimit: "80000", maxFeeGwei: "30", priorityFeeGwei: "1.5" },
    );
    setFirst(sample.json);
    setSecond(sample.hex);
  }
  return (
    <div className="workspace items-start">
      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          review.run(() =>
            Promise.all([
              readSource(first, "File A"),
              ...(second === null ? [] : [readSource(second, "File B")]),
            ]),
          );
        }}
      >
        <div className="panel-head">
          <h2>Inspect file</h2>
          <Button variant="ghost" size="sm" type="button" onClick={() => reset(true)}>
            <WandSparkles /> Use example
          </Button>
        </div>
        <div className="panel-body grid min-w-0 gap-5" key={version}>
          <SourceField
            label="File A"
            value={first}
            change={(value) => {
              review.reset();
              setFirst(value);
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-1">
            <button
              type="button"
              className="inline-flex items-center gap-2 text-accent hover:text-white"
              aria-expanded={compare}
              onClick={() => {
                review.reset();
                setSecond(compare ? null : "");
              }}
            >
              {compare ? <X size={16} /> : <Plus size={16} />}
              {compare ? "Remove file B" : "Compare a second file"}
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-white"
              onClick={() => reset()}
            >
              <RotateCcw size={14} />
              Reset
            </button>
          </div>
          {second !== null && (
            <SourceField
              label="File B"
              value={second}
              change={(value) => {
                review.reset();
                setSecond(value);
              }}
            />
          )}
          <ErrorNote>{review.error}</ErrorNote>
          <Button size="lg" type="submit" disabled={review.pending}>
            {compare ? <Files /> : <FileSearch />}
            {review.pending ? "Reading…" : compare ? "Compare files" : "Inspect file"}
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="File review">
        <div className="panel-head">
          <h2>File review</h2>
          <span className="inline-flex items-center gap-1.5 text-[13px] text-emerald-300">
            <ShieldCheck size={16} />
            Local only
          </span>
        </div>
        <div className="panel-body" aria-live="polite">
          {review.result ? (
            <Report chainId={chainId} files={review.result} />
          ) : (
            <div className="grid min-h-60 content-center justify-items-center gap-4 py-4 text-center">
              <FileSearch className="size-11 stroke-[1.25] text-accent" />
              <h3 className="text-base font-semibold">Review before signing</h3>
              <p className="max-w-sm leading-relaxed text-muted-foreground">
                Check the network, destination, calldata and maximum cost of an unsigned TxCanvas file.
                Compare JSON and HEX to spot changes.
              </p>
              <p className="text-xs text-muted-foreground">
                Files stay in this tab and out of session history.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
