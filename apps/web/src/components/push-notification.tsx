import { useState } from "react";
import { BellRing, CheckCircle2, Clock, RotateCw, TriangleAlert } from "lucide-react";
import { Button } from "@txcanvas/ui/button";
import { canRetry, type PushProgress, type Watch } from "@/lib/bridge-push";
import { useBridgeHistory } from "./use-bridge-history";

const note = "text-[13px] leading-relaxed text-muted-foreground";

const labels = {
  pending: "Sending notification…",
  accepted: "Push service accepted the alert.",
  shown: "Browser displayed the notification.",
  opened: "Notification opened.",
  unavailable: "Push delivery unavailable.",
  unconfirmed: "Device delivery unconfirmed.",
} satisfies Record<PushProgress["push"], string>;

const failures = {
  transient: "The push service is temporarily unavailable.",
  subscription: "The subscription is no longer valid.",
  rejected: "The push service declined the request.",
  timeout: "The device did not confirm display in time. The alert may still arrive.",
} satisfies Record<NonNullable<PushProgress["pushError"]>, string>;

function timestamp(time: number) {
  return new Date(time).toLocaleString("en-GB");
}

function Progress({ status }: { status: PushProgress }) {
  const { push, pushError, attempts, nextPush, shownAt, openedAt } = status;
  const received = push === "shown" || push === "opened";
  const failed = push === "unavailable" || push === "unconfirmed";
  const Icon = received ? CheckCircle2 : failed ? TriangleAlert : Clock;
  return (
    <div className={"grid min-w-0 gap-1 " + note} role="status" aria-atomic="true">
      <p
        className={
          "flex items-start gap-1.5 font-medium " +
          (received ? "text-emerald-300" : failed ? "text-amber-200" : "text-accent")
        }
      >
        <Icon size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
        {push === "pending" && pushError ? "Retry scheduled." : labels[push]}
      </p>
      {push === "accepted" && <p>Waiting for the browser to confirm display.</p>}
      {pushError && <p>{failures[pushError]}</p>}
      {(attempts !== undefined || nextPush) && (
        <p>
          {attempts !== undefined && (
            <>
              {attempts} {attempts === 1 ? "attempt" : "attempts"}
            </>
          )}
          {nextPush && (
            <>
              {attempts !== undefined && " · "}Next attempt {timestamp(nextPush)}
            </>
          )}
        </p>
      )}
      {shownAt && <p>Shown {timestamp(shownAt)}</p>}
      {openedAt && <p>Opened {timestamp(openedAt)}</p>}
    </div>
  );
}

export function PushTest() {
  const { test, busy, sendTest, dismissTest } = useBridgeHistory().push;
  const [confirmed, setConfirmed] = useState(false);
  return (
    <section aria-label="Device push test" className="mt-1 grid min-w-0 gap-2 border-t border-line pt-3">
      <h4 className="flex items-center gap-2 font-medium">
        <BellRing size={16} />
        Test this device
      </h4>
      {test ? (
        <>
          <Progress status={test} />
          <p className={note}>
            {test.push === "opened"
              ? "The device confirmed that you opened the test notification."
              : test.push === "unconfirmed" || test.push === "unavailable"
                ? "Check site permissions and system notifications. Clear this test before sending another."
                : "Open the test notification to confirm it reached you. Check system settings if you cannot see it."}{" "}
            Test expires {timestamp(test.expires)}.
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            className="justify-self-start"
            onClick={() => void dismissTest()}
          >
            Clear push test
          </Button>
        </>
      ) : (
        <>
          <p className={note}>
            Try a private alert without a transfer. Open the notification to confirm receipt. No wallet or
            blockchain access is needed.
          </p>
          <label className={"flex items-start gap-2 " + note}>
            <input
              type="checkbox"
              className="mt-1"
              disabled={busy}
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Share this browser’s push subscription with TxCanvas for a 15-minute test. Save a control token on
            this device.
          </label>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !confirmed}
            className="justify-self-start"
            onClick={() => {
              void sendTest(confirmed);
              setConfirmed(false);
            }}
          >
            Send test push
          </Button>
        </>
      )}
    </section>
  );
}

export function WatchNotification({ watch }: { watch: Watch }) {
  const { busy, retry } = useBridgeHistory().push;
  const [confirmed, setConfirmed] = useState(false);
  const notification = watch.notification;
  if (!notification) return null;
  return (
    <div className="grid min-w-0 gap-2 py-1">
      <Progress status={notification} />
      {canRetry(watch) && (
        <>
          {notification.pushError === "subscription" && (
            <p className={note}>
              Retrying renews this browser’s subscription. Recheck any other watches if renewal fails.
            </p>
          )}
          <label className={"flex items-start gap-2 " + note}>
            <input
              type="checkbox"
              className="mt-1"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Share this browser’s subscription to retry only this alert. No transaction will be sent.
          </label>
          <Button
            size="sm"
            variant="outline"
            className="justify-self-start"
            disabled={busy || !confirmed}
            onClick={() => {
              void retry(watch, confirmed);
              setConfirmed(false);
            }}
          >
            <RotateCw size={14} aria-hidden="true" />
            Retry notification
          </Button>
        </>
      )}
    </div>
  );
}
