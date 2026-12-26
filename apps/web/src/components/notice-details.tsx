import { useEffect, useEffectEvent, useState } from "react";
import { transferKey, type BridgeTransfer } from "@txcanvas/core";
import { Button } from "@txcanvas/ui/button";
import { Dialog, DialogContent } from "@txcanvas/ui/dialog";
import { BellRing, CircleCheck } from "lucide-react";
import { networks } from "@/lib/ethereum";
import { Hash, kinds } from "./transfer-reference";
import type { useBridgeHistory } from "./use-bridge-history";

export type NoticeTarget = { type: "local"; key: string } | { type: "test" | "delivery"; link: string };

export function useNoticeLink(open: (target?: NoticeTarget) => void) {
  const handle = useEffectEvent((fragment: string, fromUrl: boolean) => {
    const match = /^#bridge-history\/(test|delivery)\/([a-f0-9]{32})$/.exec(fragment);
    if (!match && fragment !== "#bridge-history") return;
    // Retain the ordinary history bookmark on reload. Scrub per-notice links immediately.
    if (fromUrl && match) window.history.replaceState(window.history.state, "", window.location.pathname);
    if (!match) return open();
    open({ type: match[1] === "test" ? "test" : "delivery", link: match[2]! });
  });
  useEffect(() => {
    const read = () => handle(window.location.hash, true);
    const message = (event: MessageEvent) => {
      if (
        event.origin === window.location.origin &&
        event.data?.type === "txcanvas-open-notice" &&
        typeof event.data.fragment === "string"
      )
        handle(event.data.fragment, false);
    };
    const frame = window.requestAnimationFrame(read);
    window.addEventListener("hashchange", read);
    navigator.serviceWorker?.addEventListener("message", message);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", read);
      navigator.serviceWorker?.removeEventListener("message", message);
    };
  }, []);
}

function Payment({ transfer, local }: { transfer: BridgeTransfer; local: boolean }) {
  return (
    <div className="grid min-w-0 gap-4">
      <div className="grid gap-1 rounded-xl border border-line bg-inset p-3">
        <span className="flex items-center gap-2 font-medium text-accent">
          <BellRing size={16} />
          {kinds[transfer.kind]}
        </span>
        <p className="text-muted-foreground">
          {local ? "Verified in this tab." : "Reported by the background watcher."} Confirm the destination
          receipt and finality independently.
        </p>
      </div>
      <dl className="grid grid-cols-1 gap-2">
        <dt className="font-medium">From · {networks[transfer.source].name}</dt>
        <dd>
          <Hash id={transfer.source} hash={transfer.hash} />
        </dd>
        <dt className="mt-2 font-medium">To · {networks[transfer.destination].name}</dt>
        <dd>
          <Hash id={transfer.destination} hash={transfer.destinationHash!} />
        </dd>
      </dl>
    </div>
  );
}

export function NoticeDetails({
  history,
  target,
  review,
}: {
  history: ReturnType<typeof useBridgeHistory>;
  target: NoticeTarget;
  review: (key?: string) => void;
}) {
  const { push, entries, remember } = history;
  const local = target.type === "local";
  const test = target.type === "test";
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (local) return;
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 5000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [local]);
  const watch =
    target.type === "delivery" &&
    push.rows.find((w) => w.notification?.link === target.link && w.state === "delivered" && w.expires > now);
  const payment = watch ? watch.transfer : undefined;
  const entry = entries.find(({ transfer: t }) =>
    target.type === "local"
      ? transferKey(t) === target.key
      : remember &&
        payment &&
        transferKey(t) === transferKey(payment) &&
        t.destination === payment.destination &&
        t.kind === payment.kind &&
        t.addedAt === payment.addedAt,
  );
  const transfer = local ? entry?.report?.status === "delivered" && entry.transfer : entry && payment;
  const probe = test && push.test?.link === target.link && push.test.expires > now ? push.test : undefined;
  const failed = !local && !!push.warning;
  const loading = !local && !push.loaded && !failed;
  const missing = !loading && !failed && !probe && !transfer;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) history.setNotice(undefined);
      }}
    >
      <DialogContent
        title={test ? "Device notification test" : "Transfer details"}
        description={
          test
            ? "This test checks notification delivery and opening. No payment was made."
            : "Opening this alert leaves your network, draft and wallet unchanged."
        }
      >
        <div className="grid min-w-0 gap-4" role="status">
          {loading ? (
            <p>Looking up the notification on this device…</p>
          ) : failed ? (
            <p className="text-amber-200">{push.warning}</p>
          ) : probe ? (
            <div className="grid gap-2 rounded-xl border border-line bg-inset p-4">
              <p className="flex items-center gap-2 font-medium text-accent">
                <CircleCheck size={16} /> Test details opened
              </p>
              <p>
                {probe.push === "opened"
                  ? "Notification opened. The server received the tap confirmation."
                  : "Waiting for the tap confirmation. Check your connection if it does not arrive."}
              </p>
              {probe.shownAt && <p>Displayed · {new Date(probe.shownAt).toLocaleString("en-GB")}</p>}
              {probe.openedAt && <p>Opened · {new Date(probe.openedAt).toLocaleString("en-GB")}</p>}
            </div>
          ) : transfer && transfer.destinationHash ? (
            <Payment transfer={transfer} local={local} />
          ) : (
            <p className="text-amber-200">
              This notification is no longer available on this device. The record may have expired or been
              removed.
            </p>
          )}
          {!local && (failed || missing || (probe && probe.push !== "opened")) && (
            <Button variant="outline" disabled={push.busy} onClick={() => void push.refresh()}>
              Refresh notification
            </Button>
          )}
          {!loading && !failed && !missing && (
            <Button onClick={() => review(entry && transferKey(entry.transfer))}>
              {test ? "Manage push test" : "View in history"}
            </Button>
          )}
          {(missing || failed) && (
            <Button variant="outline" onClick={() => history.setNotice(undefined)}>
              Dismiss
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
