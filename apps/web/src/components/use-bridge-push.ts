import { useEffect, useEffectEvent, useRef, useState } from "react";
import { bridgeTransfer, transferKey, type BridgeTransfer } from "@txcanvas/core";
import {
  allowPush,
  canRetry,
  deviceKey,
  pushSubscription,
  PushError,
  sendCommand,
  unsubscribe,
  type Command,
  type PushStatus,
  type Watch,
} from "@/lib/bridge-push";
import { useNetwork } from "@/lib/network";

type Change =
  | { action: "start"; transfer: BridgeTransfer; scan: boolean; current: () => boolean }
  | { action: "test" }
  | { action: "dismiss-test" | "clear" }
  | { action: "retry"; watch: Watch }
  | { action: "stop"; key: string };

const empty: PushStatus = { watches: [] };

export function useBridgePush(historyOpen: boolean, link?: string) {
  const open = historyOpen || !!link;
  const { chainId, offline, signal } = useNetwork();
  const [status, setStatus] = useState(empty);
  const [loadedFor, setLoadedFor] = useState<string>();
  const [enrolled, setEnrolled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState("");
  const active = useRef(new Set<string>());
  const secret = useRef<string | null>(null);
  const writing = useRef(false);
  const reading = useRef(0);
  const generation = useRef(0);

  function device() {
    let token;
    try {
      token = localStorage.getItem(deviceKey);
    } catch {
      // Keep cancellation available if storage became inaccessible after registration.
      return secret.current;
    }
    if (token && !/^[a-f0-9]{64}$/.test(token))
      throw new PushError("Saved push settings are damaged. Watches expire within 14 days.");
    secret.current = token;
    setEnrolled(!!token);
    return token;
  }

  function update(next: PushStatus) {
    active.current = new Set(next.watches.map((w) => transferKey(w.transfer)));
    setStatus(next);
    setLoadedFor(link);
    setWarning("");
  }

  async function refresh(replace = false) {
    if (writing.current || (reading.current && !replace)) return;
    const id = ++generation.current;
    reading.current = id;
    try {
      const token = device();
      const next = token ? await sendCommand({ action: "list" }, token) : empty;
      if (generation.current === id) update(next);
    } catch (error) {
      if (generation.current === id)
        setWarning(
          error instanceof PushError
            ? error.message
            : "Could not refresh push status. Saved watches may still be running.",
        );
    } finally {
      if (reading.current === id) reading.current = 0;
    }
  }

  const reload = useEffectEvent(refresh);
  const waitingForChange = link && busy;
  useEffect(() => {
    if (!open) return;
    const message = (e: MessageEvent) => {
      if (e.data === "txcanvas-bridge-update") void reload();
    };
    const storage = (e: StorageEvent) => {
      if (!e.key || e.key === deviceKey) {
        setLoadedFor(undefined);
        void reload(true);
      }
    };
    const initial = window.setTimeout(() => void reload(true), 0);
    navigator.serviceWorker?.addEventListener("message", message);
    window.addEventListener("storage", storage);
    return () => {
      window.clearTimeout(initial);
      navigator.serviceWorker?.removeEventListener("message", message);
      window.removeEventListener("storage", storage);
    };
  }, [open, link, waitingForChange]);

  const awaitingTest =
    !warning &&
    (status.test?.push === "pending" ||
      status.test?.push === "accepted" ||
      (!!link && status.test?.push === "shown"));
  useEffect(() => {
    if (!open || !enrolled) return;
    const visible = () => {
      if (!document.hidden) void reload();
    };
    const timer = window.setInterval(visible, awaitingTest ? 3000 : 60000);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [open, enrolled, awaitingTest]);

  function createDevice() {
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    try {
      localStorage.setItem(deviceKey, token);
      if (device() !== token) throw new Error();
      return token;
    } catch {
      throw new PushError("Allow device storage to manage notifications after closing this page.");
    }
  }

  async function releaseDevice() {
    try {
      localStorage.removeItem(deviceKey);
      secret.current = null;
      setEnrolled(false);
      await unsubscribe();
    } catch {
      setWarning("Push stopped. Clear site data to remove any remaining browser subscription or settings.");
    }
  }

  // Serialize changes across tabs. Keep the credential until a stop is acknowledged,
  // including after a lost start response or an interrupted page load.
  async function change(change: Change) {
    if (writing.current) return false;
    writing.current = true;
    ++generation.current;
    setBusy(true);
    setWarning("");
    const { action } = change;
    const sending = action === "start" || action === "test" || action === "retry";
    try {
      if (sending) await allowPush();
      async function apply() {
        let token = device();
        let command: Command;
        if (change.action === "start" || change.action === "test" || change.action === "retry") {
          if (change.action === "start") signal.throwIfAborted();
          if (change.action === "retry" && (!token || !canRetry(change.watch))) throw new Error();
          const renew = change.action === "retry" && change.watch.notification?.pushError === "subscription";
          const { details, previousEndpoint } = await pushSubscription(renew);
          if (change.action === "start") {
            signal.throwIfAborted();
            if (!change.current())
              throw new PushError("History changed. Review this transfer again before starting push.");
            command = {
              action: "start",
              transfer: bridgeTransfer(change.transfer),
              scan: change.scan,
              ...details,
            };
          } else if (change.action === "retry") {
            command = {
              action: "retry",
              key: transferKey(change.watch.transfer),
              ...details,
              previousEndpoint,
            };
          } else {
            command = { action: "test", ...details };
          }
          token ??= createDevice();
        } else {
          if (!token) return true;
          // A browser with only a test or a different watch must never disclose a local-only hash.
          if (change.action === "stop" && !active.current.has(change.key)) {
            update(await sendCommand({ action: "list" }, token));
            if (!active.current.has(change.key)) return true;
          }
          command = change;
        }
        const next = await sendCommand(command, token);
        update(next);
        if (!next.watches.length && !next.test) await releaseDevice();
        return true;
      }
      return navigator.locks ? await navigator.locks.request(deviceKey, apply) : await apply();
    } catch (error) {
      setWarning(
        error instanceof PushError
          ? error.message
          : sending
            ? "Could not confirm push setup. Refresh push status before trying again."
            : "The stop was not confirmed. Your records were kept. Try again before clearing site data.",
      );
      return false;
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function start(transfer: BridgeTransfer, scan: boolean, confirmed: boolean, current: () => boolean) {
    if (offline || signal.aborted || chainId !== transfer.destination || !confirmed || !current()) return;
    return change({ action: "start", transfer, scan, current });
  }

  function needsStop() {
    try {
      return !!(writing.current || secret.current || localStorage.getItem(deviceKey));
    } catch {
      return !!(writing.current || secret.current);
    }
  }
  return {
    loaded: loadedFor === link,
    rows: status.watches,
    test: status.test,
    busy,
    warning,
    enrolled,
    refresh,
    start,
    needsStop,
    sendTest: (confirmed: boolean) => confirmed && !status.test && change({ action: "test" }),
    dismissTest: () => change({ action: "dismiss-test" }),
    retry: (watch: Watch, confirmed: boolean) =>
      confirmed && canRetry(watch) && change({ action: "retry", watch }),
    has: (key: string) => active.current.has(key),
    stop: (key?: string) => change(key ? { action: "stop", key } : { action: "clear" }),
  };
}
