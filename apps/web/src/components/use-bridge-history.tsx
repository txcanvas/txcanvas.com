import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  bridgeTransfer,
  historyLimit,
  readBridgeHistory,
  transferKey,
  type BridgeTransfer,
} from "@txcanvas/core";
import { checkBridgeTransfer, type TransferStatus } from "@txcanvas/sdk";
import { CircleCheck, X } from "lucide-react";
import { NoticeDetails, useNoticeLink, type NoticeTarget } from "./notice-details";
import { useDeliveryAlerts } from "./use-delivery-alerts";
import { useBridgePush } from "./use-bridge-push";
import { message, networks, rpcUrls } from "@/lib/ethereum";
import { useNetwork } from "@/lib/network";

const storageKey = "txcanvas.bridge-history.v1";
export const maxTrackers = 3;
type Entry = {
  transfer: BridgeTransfer;
  report?: TransferStatus;
  checked?: number;
  error?: string;
  activity?: "checking" | "tracking";
  scan?: boolean;
  background?: boolean;
  unread?: boolean;
};
type Operation = { controller: AbortController; timer?: number };
function useTransferLog() {
  const { chainId, offline, signal: session } = useNetwork();
  const [notice, setNotice] = useState<NoticeTarget>();
  const alerts = useDeliveryAlerts((key) => setNotice({ type: "local", key }));
  const [open, setOpen] = useState(false);
  const push = useBridgePush(open, notice && notice.type !== "local" ? notice.link : undefined);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState("");
  const [remember, setRemember] = useState(false);
  const [warning, setWarning] = useState("");
  const latest = useRef<Entry[]>([]);
  const persistent = useRef(false);
  const operations = useRef(new Map<string, Operation>());

  function store(rows: Entry[], save: boolean) {
    try {
      if (save) localStorage.setItem(storageKey, JSON.stringify(rows.map((e) => bridgeTransfer(e.transfer))));
      else localStorage.removeItem(storageKey);
      persistent.current = save;
      setRemember(save);
      setWarning("");
    } catch {
      persistent.current = false;
      setRemember(false);
      setWarning(
        "Device storage unavailable. Changes stay in this tab. Clear site data to remove any older saved copies.",
      );
    }
  }
  function replace(rows: Entry[], save = false) {
    latest.current = rows;
    setEntries(rows);
    if (save && persistent.current) store(rows, true);
  }
  function update(key: string, fields: Partial<Entry>) {
    replace(latest.current.map((e) => (transferKey(e.transfer) === key ? { ...e, ...fields } : e)));
  }
  function stop(key: string) {
    operations.current.get(key)?.controller.abort();
  }
  useEffect(() => {
    const running = operations.current;
    function restore() {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw === null) return;
        const restored = readBridgeHistory(raw).map((transfer) => ({ transfer }));
        persistent.current = true;
        setRemember(true);
        latest.current = restored;
        setEntries(restored);
      } catch {
        setWarning("Saved history could not be read. Use Clear history to remove the saved copy.");
      }
    }
    function storage(event: StorageEvent) {
      if (event.key !== storageKey && event.key !== null) return;
      persistent.current = false;
      setRemember(false);
      setWarning("Device history changed in another tab. Saving here is paused. Reload to use that copy.");
    }
    restore();
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("storage", storage);
      for (const op of running.values()) op.controller.abort();
    };
  }, []);
  function save(value: unknown, editReceipt = false) {
    const transfer = bridgeTransfer(value),
      key = transferKey(transfer);
    const old = latest.current.find((e) => transferKey(e.transfer) === key);
    if (old && (old.transfer.destination !== transfer.destination || old.transfer.kind !== transfer.kind))
      throw new Error("This source hash already has a different route. Remove that entry first.");
    if (!old || (editReceipt && old.transfer.destinationHash !== transfer.destinationHash)) {
      stop(key);
      alerts.close(key);
      const others = latest.current.filter((e) => transferKey(e.transfer) !== key);
      if (others.length >= historyLimit) {
        const oldest = [...others].reverse().find((e) => !e.activity && !push.has(transferKey(e.transfer)));
        if (!oldest) throw new Error("Remove an old push result or transfer to make room.");
        if (oldest) {
          alerts.forget(transferKey(oldest.transfer));
          others.splice(others.indexOf(oldest), 1);
        }
      }
      replace(
        [{ transfer: { ...transfer, addedAt: old?.transfer.addedAt ?? transfer.addedAt } }, ...others],
        true,
      );
    }
    setSelected(key);
  }
  function dismiss(key: string) {
    alerts.close(key);
    update(key, { unread: false });
  }
  async function remove(key: string) {
    if (push.needsStop() && !(await push.stop(key))) return;
    alerts.forget(key);
    stop(key);
    replace(
      latest.current.filter((e) => transferKey(e.transfer) !== key),
      true,
    );
    if (key === selected) setSelected("");
  }
  async function clear() {
    if (push.needsStop() && !(await push.stop())) return;
    for (const op of operations.current.values()) op.controller.abort();
    for (const entry of latest.current) alerts.forget(transferKey(entry.transfer));
    alerts.disable();
    replace([]);
    setSelected("");
    store([], false);
  }

  function check(
    transfer: BridgeTransfer,
    confirmed: boolean,
    auto: boolean,
    scan: boolean,
    background: boolean,
  ) {
    const key = transferKey(transfer);
    const running = operations.current;
    if (
      !confirmed ||
      offline ||
      session.aborted ||
      transfer.destination !== chainId ||
      running.has(key) ||
      running.size >= maxTrackers ||
      !latest.current.some((e) => e.transfer === transfer)
    )
      return;
    const controller = new AbortController();
    const op: Operation = { controller };
    running.set(key, op);
    const { signal } = controller;
    const cancel = () => controller.abort();
    session.addEventListener("abort", cancel, { once: true });
    signal.addEventListener(
      "abort",
      () => {
        session.removeEventListener("abort", cancel);
        window.clearTimeout(op.timer);
        running.delete(key);
        update(key, { activity: undefined, scan: undefined, background: undefined });
      },
      { once: true },
    );
    update(key, {
      activity: auto ? "tracking" : "checking",
      error: undefined,
      scan,
      background: auto && background,
    });
    let first = true,
      failures = 0,
      attempts = 0;
    async function poll() {
      if (signal.aborted) return;
      if (auto && !background && document.hidden) {
        op.timer = window.setTimeout(poll, 10000);
        return;
      }
      attempts++;
      try {
        const report = await checkBridgeTransfer({
          transfer,
          offline,
          confirmed,
          scan,
          signal,
          historical: first,
          sourceUrl: rpcUrls[transfer.source],
          destinationUrl: rpcUrls[transfer.destination],
        });
        if (signal.aborted) return;
        if (report.status !== "pending" && report.status !== "waiting" && report.status !== "proven")
          first = false;
        failures = 0;
        if (report.status === "delivered" && report.destinationHash) {
          // Only a fully verified payment may replace a linked failure or
          // become a saved hint. Never persist the result or the consent.
          const proof = bridgeTransfer({ ...transfer, destinationHash: report.destinationHash });
          const announce = alerts.announce(key, push.has(key));
          replace(
            latest.current.map((e) =>
              transferKey(e.transfer) !== key
                ? e
                : {
                    ...e,
                    transfer: proof,
                    report,
                    checked: Date.now(),
                    error: undefined,
                    unread: e.unread || announce,
                  },
            ),
            proof.destinationHash !== transfer.destinationHash,
          );
        } else {
          alerts.close(key);
          update(key, { report, checked: Date.now(), error: undefined, unread: false });
        }
        if (["delivered", "claimed", "failed", "expired"].includes(report.status)) return cancel();
      } catch (error) {
        if (signal.aborted) return;
        failures++;
        alerts.close(key);
        update(key, { report: undefined, checked: Date.now(), error: message(error), unread: false });
      }
      if (!auto || failures >= 3 || attempts >= 120) return cancel();
      op.timer = window.setTimeout(poll, 60000);
    }
    void poll();
  }
  return {
    open,
    setOpen,
    notice,
    setNotice,
    entries,
    selected,
    setSelected,
    remember,
    warning,
    alerts,
    push,
    startPush(transfer: BridgeTransfer, scan: boolean, confirmed: boolean) {
      return push.start(
        transfer,
        scan,
        confirmed,
        () => persistent.current && latest.current.some((e) => e.transfer === transfer && !e.activity),
      );
    },
    dismiss,
    toggle: async (on: boolean) => {
      if (on || !push.needsStop() || (await push.stop())) store(latest.current, on);
    },
    save,
    remove,
    clear,
    check,
    stop,
  };
}

export function TrackingIndicator({ show }: { show: () => void }) {
  const history = useBridgeHistory();
  const { entries, setOpen, setSelected, dismiss, notice, setNotice } = history;
  useNoticeLink((target) => {
    setNotice(target);
    if (!target) {
      setOpen(true);
      show();
    }
  });
  function review(key?: string) {
    setNotice(undefined);
    if (key) {
      dismiss(key);
      setSelected(key);
    }
    setOpen(true);
    show();
    window.requestAnimationFrame(() => {
      const element = document.getElementById(key ? "transfer-details" : "push-test");
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: "start" });
    });
  }
  const active = entries.filter((e) => e.activity);
  const arrivals = entries.filter((e) => e.unread && e.report?.status === "delivered");
  const latest = arrivals.sort((a, b) => (b.checked ?? 0) - (a.checked ?? 0))[0];
  return (
    <>
      {notice && <NoticeDetails history={history} target={notice} review={review} />}
      <div role="status" aria-live="polite" aria-atomic="true">
        {latest && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-300/30 bg-emerald-300/5 px-4 py-3 text-sm">
            <CircleCheck className="size-5 text-emerald-300" aria-hidden="true" />
            <span className="flex-1 text-emerald-200 font-medium">
              {arrivals.length > 1
                ? arrivals.length + " verified deliveries"
                : (latest.report?.symbol ?? "Bridge") +
                  " delivery verified on " +
                  networks[latest.transfer.destination].short}
            </span>
            <button
              type="button"
              className="font-medium text-accent hover:underline"
              onClick={() => review(transferKey(latest.transfer))}
            >
              View transfer
            </button>
            <button
              type="button"
              aria-label="Dismiss delivery alert"
              className="rounded-md p-2 hover:bg-inset"
              onClick={() => dismiss(transferKey(latest.transfer))}
            >
              <X size={16} />
            </button>
          </div>
        )}
      </div>
      {active.length > 0 && (
        <button
          type="button"
          className="mb-3 inline-flex items-center gap-2 text-sm font-medium text-accent"
          onClick={() => {
            setOpen(true);
            show();
          }}
        >
          <span aria-hidden="true" className="size-2 rounded-full bg-emerald-300" /> {active.length} active
          bridge {active.length === 1 ? "check" : "checks"} · Manage tracking
        </button>
      )}
    </>
  );
}

const Context = createContext<ReturnType<typeof useTransferLog> | null>(null);
export function BridgeHistoryProvider({ children }: { children: ReactNode }) {
  const history = useTransferLog();
  return <Context.Provider value={history}>{children}</Context.Provider>;
}
export function useBridgeHistory() {
  const history = useContext(Context);
  if (!history) throw new Error("Missing history context.");
  return history;
}
