import { useEffect, useRef, useState } from "react";

const unavailable = "Browser notifications are unavailable here. In-app alerts still work.";
const denied = "Notifications are blocked. Check the site's browser permissions or use in-app alerts.";

/** A browser grant alone never opts this tab in. Keep identifiers and
 * amounts off the lock screen. Browser errors cannot change a receipt. */
export function useDeliveryAlerts(openTransfer: (key: string) => void) {
  const [enabled, setEnabled] = useState(false);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState("");
  const allowed = useRef(false);
  const generation = useRef(0);
  const active = useRef(new Map<string, Notification>());
  const sent = useRef(new Set<string>());

  function close(key: string) {
    const notification = active.current.get(key);
    active.current.delete(key);
    try {
      notification?.close();
    } catch {
      /* The OS can already have closed it. */
    }
  }
  function forget(key: string) {
    close(key);
    sent.current.delete(key);
  }
  function disable() {
    ++generation.current;
    allowed.current = false;
    setEnabled(false);
    setPending(false);
    setNote("");
    for (const key of active.current.keys()) close(key);
  }
  useEffect(
    () => () => {
      ++generation.current;
      allowed.current = false;
      for (const key of active.current.keys()) close(key);
    },
    [],
  );

  async function enable() {
    const id = ++generation.current;
    setNote("");
    setPending(true);
    try {
      if (!window.isSecureContext || typeof Notification !== "function") {
        setNote(unavailable);
        return;
      }
      const permission =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
      if (id !== generation.current) return;
      if (permission !== "granted") {
        setNote(permission === "denied" ? denied : "Permission was not granted. In-app alerts still work.");
        return;
      }
      allowed.current = true;
      setEnabled(true);
    } catch {
      if (id === generation.current) setNote(unavailable);
    } finally {
      if (id === generation.current) setPending(false);
    }
  }

  function announce(key: string, hasPush = false) {
    if (sent.current.has(key)) return false;
    sent.current.add(key);
    if (allowed.current && !hasPush) {
      try {
        if (Notification.permission !== "granted") {
          disable();
          setNote(denied);
        } else {
          const notification = new Notification("TxCanvas · Delivery verified", {
            body: "Open Bridge history to review the payment and confirm finality.",
            silent: true,
          });
          active.current.set(key, notification);
          notification.onclick = () => {
            if (active.current.get(key) !== notification || !allowed.current) return;
            window.focus();
            close(key);
            openTransfer(key);
          };
          notification.onclose = () => {
            if (active.current.get(key) === notification) active.current.delete(key);
          };
          notification.onerror = () => {
            if (active.current.get(key) !== notification) return;
            disable();
            setNote(unavailable);
          };
        }
      } catch {
        disable();
        setNote(unavailable);
      }
    }
    return true;
  }

  return { enabled, pending, note, enable, disable, announce, close, forget };
}
