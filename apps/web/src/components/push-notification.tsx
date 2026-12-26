import { useState, useSyncExternalStore, type ReactNode } from "react";
import { BellRing, CheckCircle2, Clock, RotateCw, TriangleAlert } from "lucide-react";
import { Button } from "@txcanvas/ui/button";
import { canRetry, type PushProgress, type Watch } from "@/lib/bridge-push";
import { useBridgeHistory } from "./use-bridge-history";

const note = "text-[13px] leading-relaxed text-muted-foreground";

const standalone = "(display-mode: standalone)";

function watchSetup(refresh: () => void) {
  const display = window.matchMedia(standalone);
  display.addEventListener("change", refresh);
  window.addEventListener("focus", refresh);
  return () => {
    display.removeEventListener("change", refresh);
    window.removeEventListener("focus", refresh);
  };
}

function setup() {
  // iPadOS can present a desktop Safari user agent. Check the launch mode
  // separately because a Home Screen app has its own notification permission.
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (!ios && !/Android/.test(navigator.userAgent)) return "desktop";
  const installed =
    window.matchMedia(standalone).matches || ("standalone" in navigator && navigator.standalone === true);
  if (ios && !installed) return "install";
  if (
    !window.isSecureContext ||
    !navigator.serviceWorker ||
    !window.PushManager ||
    !window.Notification ||
    !navigator.locks
  )
    return ios ? "ios-unavailable" : "android-unavailable";
  if (Notification.permission === "denied") return "denied";
  return installed ? "installed" : "android";
}

export function PushSetup({ children, probe = false }: { children: ReactNode; probe?: boolean }) {
  const mode = useSyncExternalStore(watchSetup, setup, () => null);
  if (!mode) return null;
  if (mode === "install")
    return (
      <div className={"grid gap-1 " + note}>
        <p>On iOS or iPadOS 16.4 or later, use the Home Screen app for push notifications.</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>In Safari, tap Share and choose Add to Home Screen.</li>
          <li>Turn on Open as Web App if shown, then tap Add.</li>
          <li>Open TxCanvas from the Home Screen and go to Bridge history to test this device.</li>
        </ol>
      </div>
    );
  if (mode === "ios-unavailable" || mode === "android-unavailable")
    return (
      <p className={note}>
        Web Push is unavailable here.{" "}
        {mode === "ios-unavailable"
          ? "Use the Home Screen app on iOS or iPadOS 16.4 or later."
          : "Try the latest version of Chrome on Android."}
      </p>
    );
  if (mode === "denied")
    return (
      <p className={note}>
        Notifications are blocked. Allow notifications for TxCanvas in your site or device settings, then
        return here.
      </p>
    );
  return (
    <>
      {probe && mode === "android" && (
        <p className={note}>
          On Android you can test in this tab. To install TxCanvas, open the Chrome menu and look for
          Install and create shortcut or Add to Home screen.
        </p>
      )}
      {probe && mode === "installed" && (
        <p className={note}>Keep TxCanvas installed and allow notifications when prompted.</p>
      )}
      {children}
    </>
  );
}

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
    <section
      id="push-test"
      tabIndex={-1}
      aria-label="Device push test"
      className="mt-1 grid min-w-0 gap-2 border-t border-line pt-3"
    >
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
                : "Close the tab or app, then tap the notification. Check the display and open times here."}{" "}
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
        <PushSetup probe>
          <p className={note}>
            Send a private test without a wallet or transfer. Close the tab or app, then tap the notification
            to check the display and open times here.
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
        </PushSetup>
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
        <PushSetup>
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
        </PushSetup>
      )}
    </div>
  );
}
