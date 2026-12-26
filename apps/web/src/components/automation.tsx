import { useEffect, useRef, useState } from "react";
import { ArrowRight, Clock3, Download, Upload } from "lucide-react";
import { formatEther, formatGwei, zeroHash } from "viem";
import {
  buildTimelock,
  importWatch,
  MAX_TASK_BYTES,
  prepareWatch,
  watchReady,
  type DraftChainId,
  type NetworkSample,
  type Transaction,
  type WatchInput,
  type WatchPlan,
} from "@txcanvas/core";
import { createReadClient } from "@txcanvas/sdk";
import { Button } from "@txcanvas/ui/button";
import { downloadText } from "@/lib/download";
import { message } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";
import { CodeOutput, CopyButton, ErrorNote, Field, Row, useRequest } from "./common";

type OpenBuilder = (draft: Transaction) => void;
type Timelock = ReturnType<typeof buildTimelock>;
type Observation = {
  status: "idle" | "watching" | "ready";
  checked?: string;
  sample?: NetworkSample;
  error?: string;
};
const conditions = {
  utc: "UTC time reached",
  block: "Block number at least",
  gas: "Gas price at most",
};
const empty: WatchInput = { to: "", valueEth: "", data: "", condition: "utc", threshold: "" };
const emptyLock = { controller: "", delay: "", predecessor: "", salt: "" };

export function AutomationTool({
  chainId,
  openBuilder,
}: {
  chainId: DraftChainId;
  openBuilder: OpenBuilder;
}) {
  const { name } = useNetwork();
  const [mode, setMode] = useState<"watch" | "schedule" | "execute">("watch");
  const [input, setInput] = useState(empty);
  const [lock, setLock] = useState(emptyLock);
  const [review, setReview] = useState<WatchPlan | Timelock>();
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const reading = useRequest<WatchPlan>();
  const watching = mode === "watch";

  function reset() {
    reading.reset();
    setReview(undefined);
    setError("");
  }
  function edit(patch: Partial<WatchInput>) {
    reset();
    setInput((prev) => ({ ...prev, ...patch }));
  }
  function editLock(patch: Partial<typeof lock>) {
    reset();
    setLock((prev) => ({ ...prev, ...patch }));
  }
  async function loadTask(source: File) {
    reset();
    const plan = await reading.run(async () => {
      if (source.size > MAX_TASK_BYTES) throw new Error("Limit the task file to 256 KiB.");
      const content = new TextDecoder("utf-8", { fatal: true }).decode(await source.arrayBuffer());
      return importWatch(content, chainId);
    });
    if (plan) {
      const { to, valueEth, data, condition, threshold } = plan.task;
      setInput({ to, valueEth, data, condition, threshold });
    }
  }
  function preview() {
    if (review || reading.pending || reading.error) return;
    try {
      setReview(
        mode === "watch" ? prepareWatch(input, chainId) : buildTimelock({ ...input, ...lock, mode }),
      );
    } catch (cause) {
      setError(message(cause));
    }
  }
  const action = review && ("action" in review ? review.action : review.tx);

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
          <h2>Automation</h2>
          {watching && (
            <>
              <input
                ref={file}
                hidden
                type="file"
                aria-label="Task file"
                accept="application/json,.json"
                onChange={(event) => {
                  const source = event.target.files?.[0];
                  event.target.value = "";
                  if (source) void loadTask(source);
                }}
              />
              <Button type="button" variant="ghost" size="sm" onClick={() => file.current?.click()}>
                <Upload /> Import JSON
              </Button>
            </>
          )}
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <label className="grid min-w-0 gap-2 font-medium">
            Task type
            <select
              className="h-12 min-w-0 rounded-lg border border-line bg-inset px-3"
              value={mode}
              onChange={(event) => {
                const next = event.target.value as typeof mode;
                reset();
                if (watching || next === "watch") {
                  setInput(empty);
                  setLock(emptyLock);
                }
                setMode(next);
              }}
            >
              <option value="watch">Local watch</option>
              <option value="schedule">Timelock · Schedule</option>
              <option value="execute">Timelock · Execute</option>
            </select>
          </label>
          {watching ? (
            <>
              {reading.pending && <p role="status">Reading task…</p>}
              {reading.result && (
                <p role="status" className="text-accent">
                  Task loaded. Review the details before starting.
                </p>
              )}
              <ErrorNote>
                {reading.error && reading.error + " Edit the fields or import another file."}
              </ErrorNote>
              <label className="grid min-w-0 gap-2 font-medium">
                Watch condition
                <select
                  className="h-12 min-w-0 rounded-lg border border-line bg-inset px-3"
                  value={input.condition}
                  onChange={(event) =>
                    edit({ condition: event.target.value as WatchInput["condition"], threshold: "" })
                  }
                >
                  {Object.entries(conditions).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {input.condition === "utc" ? (
                <label className="grid min-w-0 gap-2 font-medium">
                  Date and time (UTC)
                  <input
                    className="h-12 w-full min-w-0 rounded-lg border border-line bg-inset px-3 [color-scheme:dark]"
                    type="datetime-local"
                    step="1"
                    value={input.threshold.slice(0, -1)}
                    onChange={(event) => {
                      const value = event.target.value;
                      edit({ threshold: value ? value + (value.length === 16 ? ":00Z" : "Z") : "" });
                    }}
                  />
                </label>
              ) : (
                <Field
                  label={input.condition === "block" ? "Target block" : "Maximum gas price (Gwei)"}
                  value={input.threshold}
                  numeric
                  onChange={(threshold) => edit({ threshold })}
                />
              )}
            </>
          ) : (
            <Field
              label="Timelock controller"
              placeholder="0x…"
              value={lock.controller}
              onChange={(controller) => editLock({ controller })}
            />
          )}
          <Field
            label="Target address"
            placeholder="0x…"
            value={input.to}
            onChange={(to) => edit({ to })}
          />
          <Field
            label="Value (ETH)"
            numeric
            placeholder="0"
            value={input.valueEth}
            onChange={(valueEth) => edit({ valueEth })}
          />
          <Field
            label="Calldata"
            placeholder="0x"
            multiline
            value={input.data}
            onChange={(data) => edit({ data })}
          />
          {!watching && (
            <>
              <Field
                label="Predecessor ID (optional)"
                placeholder="Blank for no dependency"
                value={lock.predecessor}
                onChange={(predecessor) => editLock({ predecessor })}
              />
              <Field
                label="Salt (bytes32)"
                placeholder="0x…"
                value={lock.salt}
                onChange={(salt) => editLock({ salt })}
                labelAction={
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => editLock({ salt: zeroHash })}
                  >
                    Use zero salt
                  </Button>
                }
              />
              {mode === "schedule" && (
                <Field
                  label="Delay (seconds)"
                  numeric
                  value={lock.delay}
                  onChange={(delay) => editLock({ delay })}
                />
              )}
            </>
          )}
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg" disabled={reading.pending || Boolean(review || reading.error)}>
            Review task <ArrowRight />
          </Button>
        </div>
      </form>
      <section className="panel" aria-label="Task review">
        <div className="panel-head">
          <h2>Task review</h2>
          <Clock3 className="size-5 text-muted-foreground" />
        </div>
        <div className="panel-body grid grid-cols-1 gap-5">
          <dl className="grid grid-cols-1 gap-3">
            <Row label="Network">
              {name} · {chainId}
            </Row>
            {action && (
              <>
                <Row label="Target">
                  <code className="text-xs">{action.to}</code>
                </Row>
                <Row label="Call value">{formatEther(action.value)} ETH</Row>
              </>
            )}
          </dl>
          <p className="rounded-lg bg-amber-300/10 p-4 text-[13px] leading-relaxed text-amber-200">
            {watching
              ? "Keep this tool open. Checks may be delayed by the browser and stop on edits or navigation. A match only prompts you to review the draft."
              : "OpenZeppelin TimelockController uses its own ETH for this call. Check roles, balance, minimum delay and operation state independently. Execute requires a separate transaction."}
          </p>
          {!review ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {watching
                ? "Create a reminder or import a task. UTC uses your device clock. Block and gas checks require online mode. Nothing starts automatically."
                : "Enter the same target, ETH amount, data, predecessor and salt for scheduling and execution. Compare the operation ID before signing."}
            </p>
          ) : "task" in review ? (
            <WatchReview plan={review} openBuilder={openBuilder} />
          ) : (
            <TimelockReview draft={review} openBuilder={openBuilder} />
          )}
        </div>
      </section>
    </div>
  );
}

function WatchReview({ plan, openBuilder }: { plan: WatchPlan; openBuilder: OpenBuilder }) {
  const { offline, endpoint, signal, name } = useNetwork();
  const [observation, setObservation] = useState<Observation>({ status: "idle" });
  const { status, checked, sample, error } = observation;
  const { condition, threshold, chainId } = plan.task;
  const remote = condition !== "utc";
  const blocked = remote && offline;

  useEffect(() => {
    if (status !== "watching" || blocked) return;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    // The offline network signal is already aborted. UTC watches need no network session.
    if (remote) {
      if (signal.aborted) return;
      signal.addEventListener("abort", cancel, { once: true });
    }
    const client = remote ? createReadClient(chainId, endpoint, controller.signal) : undefined;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const sample = await client?.getStatus();
        if (controller.signal.aborted) return;
        const now = Date.now();
        const ready = watchReady(plan, now, sample);
        setObservation({
          status: ready ? "ready" : "watching",
          sample,
          checked: new Date(now).toISOString(),
        });
        if (!ready) timer = setTimeout(poll, remote ? 20_000 : 1000);
      } catch (cause) {
        if (!controller.signal.aborted) setObservation({ status: "idle", error: message(cause) });
      }
    }
    void poll();
    return () => {
      clearTimeout(timer);
      cancel();
      signal.removeEventListener("abort", cancel);
    };
  }, [status, plan, blocked, remote, endpoint, chainId, signal]);

  return (
    <>
      <div className="grid min-w-0 gap-2">
        <h3 className="font-medium">{conditions[condition]}</h3>
        <code className="break-all text-accent">
          {threshold}
          {condition === "gas" && " Gwei"}
        </code>
      </div>
      <CodeOutput text={plan.tx.data} label="Copy calldata" />
      <Button
        type="button"
        variant="outline"
        onClick={() => downloadText("txcanvas-task-" + chainId + ".json", plan.json)}
      >
        <Download /> Export JSON
      </Button>
      <p className="text-sm leading-relaxed text-muted-foreground">
        {blocked
          ? "Block and gas checks are unavailable offline. Export the task to use it later."
          : remote
            ? "This watch checks the chain ID, block and gas price at the " +
              name +
              " RPC every 20 seconds. Your draft stays local."
            : "This tab checks your device clock every second. UTC time works offline."}
      </p>
      <div role="status" className="grid grid-cols-1 gap-2 text-sm">
        {status === "watching" && <span className="text-accent">Watching for a match…</span>}
        {status === "ready" && <strong className="text-accent">Condition met. Ready for review.</strong>}
        {checked && <span className="text-muted-foreground">Checked {checked}</span>}
        {sample && (
          <span className="break-all">
            Block {String(sample.blockNumber)} · {formatGwei(sample.gasPrice)} Gwei
          </span>
        )}
      </div>
      <ErrorNote>{error}</ErrorNote>
      {status === "watching" ? (
        <Button variant="outline" onClick={() => setObservation({ status: "idle" })}>
          Stop watching
        </Button>
      ) : (
        <Button
          variant={status === "ready" ? "outline" : "default"}
          disabled={blocked}
          onClick={() => setObservation({ status: "watching" })}
        >
          {status === "ready" ? "Check again" : "Start watching"}
        </Button>
      )}
      {status === "ready" && <ConfirmDraft tx={plan.tx} openBuilder={openBuilder} />}
    </>
  );
}

function TimelockReview({ draft, openBuilder }: { draft: Timelock; openBuilder: OpenBuilder }) {
  return (
    <>
      <dl className="grid grid-cols-1 gap-3">
        <Row label="Method">
          <code>{draft.mode}</code>
        </Row>
        <Row label="Controller">
          <code className="text-xs">{draft.tx.to}</code>
        </Row>
        <Row label="Outer value">0 ETH</Row>
        {draft.delay !== undefined && <Row label="Delay">{String(draft.delay)} seconds</Row>}
        <Row label="Predecessor">
          <code className="text-xs">{draft.predecessor}</code>
        </Row>
        <Row label="Salt">
          <code className="text-xs">{draft.salt}</code>
        </Row>
        <Row label="Operation ID">
          <code className="text-xs text-accent">{draft.operationId}</code>
        </Row>
      </dl>
      <CopyButton text={draft.operationId} label="Copy operation ID" />
      <h3 className="font-medium">Target calldata</h3>
      <CodeOutput text={draft.action.data} label="Copy target data" />
      <h3 className="font-medium">Controller calldata</h3>
      <CodeOutput text={draft.tx.data} label="Copy controller data" />
      <ConfirmDraft tx={draft.tx} openBuilder={openBuilder} />
    </>
  );
}

function ConfirmDraft({ tx, openBuilder }: { tx: Transaction; openBuilder: OpenBuilder }) {
  const [confirmed, setConfirmed] = useState(false);
  return (
    <>
      <label className="flex cursor-pointer items-start gap-2 text-sm leading-relaxed">
        <input
          type="checkbox"
          className="mt-1"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        I reviewed the chain, target, value and calldata. I will recheck conditions before signing.
      </label>
      <Button disabled={!confirmed} onClick={() => openBuilder(tx)}>
        Open in builder <ArrowRight />
      </Button>
    </>
  );
}
