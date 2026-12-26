import { useEffect, useEffectEvent, useRef, useState } from "react";
import { bridgeTransfer, transferKey, type BridgeTransfer } from "@txcanvas/core";
import {
  allowPush,
  deviceKey,
  pushEndpoint,
  PushError,
  sendCommand,
  unsubscribe,
  type Command,
  type Watch,
} from "@/lib/bridge-push";
import { useNetwork } from "@/lib/network";

export function useBridgePush(open: boolean) {
  const { chainId, offline, signal } = useNetwork();
  const [rows, setRows] = useState<Watch[]>([]);
  const [enrolled, setEnrolled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState("");
  const active = useRef(new Set<string>());
  const secret = useRef<string | null>(null);
  const writing = useRef(false);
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

  function update(watches: Watch[]) {
    active.current = new Set(watches.map((w) => transferKey(w.transfer)));
    setRows(watches);
    setWarning("");
  }

  async function refresh() {
    if (writing.current) return;
    const id = ++generation.current;
    try {
      const token = device();
      const watches = token ? await sendCommand({ action: "list" }, token) : [];
      if (generation.current === id) update(watches);
    } catch (error) {
      if (generation.current === id)
        setWarning(
          error instanceof PushError
            ? error.message
            : "Could not refresh push status. Saved watches may still be running.",
        );
    }
  }
  const reload = useEffectEvent(refresh);
  useEffect(() => {
    if (!open) return;
    const visible = () => {
      if (!document.hidden) void reload();
    };
    const message = (e: MessageEvent) => {
      if (e.data === "txcanvas-bridge-update") void reload();
    };
    const storage = (e: StorageEvent) => {
      if (!e.key || e.key === deviceKey) void reload();
    };
    const initial = window.setTimeout(() => void reload(), 0);
    const timer = window.setInterval(visible, 60000);
    navigator.serviceWorker?.addEventListener("message", message);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("storage", storage);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      navigator.serviceWorker?.removeEventListener("message", message);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("storage", storage);
    };
  }, [open]);

  // Serialize changes across tabs. Keep the credential until a stop is acknowledged,
  // including after a lost start response or an interrupted page load.
  async function change(
    action: "start" | "stop" | "clear",
    key?: string,
    start?: { transfer: BridgeTransfer; scan: boolean; current: () => boolean },
  ) {
    if (writing.current) return false;
    writing.current = true;
    ++generation.current;
    setBusy(true);
    setWarning("");
    try {
      if (start) await allowPush();
      async function apply() {
        let token = device();
        let command: Command;
        if (start) {
          signal.throwIfAborted();
          const endpoint = await pushEndpoint();
          signal.throwIfAborted();
          if (!start.current())
            throw new PushError("History changed. Review this transfer again before starting push.");
          if (!token) {
            token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
              b.toString(16).padStart(2, "0"),
            ).join("");
            localStorage.setItem(deviceKey, token);
            if (device() !== token) throw new Error();
          }
          command = {
            action: "start",
            transfer: bridgeTransfer(start.transfer),
            endpoint,
            confirmed: true,
            scan: start.scan,
          };
        } else {
          if (!token) return true;
          command = key ? { action: "stop", key } : { action: "clear" };
        }
        const watches = await sendCommand(command, token);
        update(watches);
        if (!watches.length) {
          try {
            localStorage.removeItem(deviceKey);
            secret.current = null;
            setEnrolled(false);
            await unsubscribe();
          } catch {
            setWarning(
              "Server watches stopped. Clear site data to remove any remaining browser subscription or settings.",
            );
          }
        }
        return true;
      }
      return navigator.locks ? await navigator.locks.request(deviceKey, apply) : await apply();
    } catch (error) {
      setWarning(
        error instanceof PushError
          ? error.message
          : action === "start"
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
    return change("start", undefined, { transfer, scan, current });
  }

  function needsStop() {
    try {
      return !!(writing.current || secret.current || localStorage.getItem(deviceKey));
    } catch {
      return !!(writing.current || secret.current);
    }
  }
  return {
    rows,
    busy,
    warning,
    enrolled,
    refresh,
    start,
    needsStop,
    has: (key: string) => active.current.has(key),
    stop: (key?: string) => change(key ? "stop" : "clear", key),
  };
}
