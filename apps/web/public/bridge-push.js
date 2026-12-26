/* global self, AbortSignal */
// No fetch interception or transaction details. A legacy empty push carries no receipt.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));

function valid(data) {
  return (
    data?.v === 1 &&
    (data.type === "test" || data.type === "delivery") &&
    typeof data.device === "string" &&
    /^[a-f0-9]{64}$/.test(data.device) &&
    typeof data.receipt === "string" &&
    /^[a-f0-9]{32}$/.test(data.receipt)
  );
}

async function acknowledge(data, stage) {
  if (valid(data)) {
    const { device, receipt } = data;
    // A lost response is safe to repeat. Never acknowledge a rejected display.
    for (let i = 0; i < 2; i++) {
      try {
        const res = await self.fetch("/api/bridge-watch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          redirect: "error",
          credentials: "omit",
          cache: "no-store",
          body: JSON.stringify({ action: "ack", device, receipt, stage }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.status < 500) break;
      } catch {
        /* An offline device can still open history. */
      }
    }
  }
  const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const page of pages) page.postMessage("txcanvas-bridge-update");
}

async function display(event) {
  let data;
  try {
    const parsed = event.data?.json();
    if (valid(parsed)) data = { v: 1, type: parsed.type, device: parsed.device, receipt: parsed.receipt };
  } catch {
    /* Older subscriptions receive a generic update. */
  }
  const test = data?.type === "test";
  await self.registration.showNotification(
    test ? "TxCanvas · Test notification" : "TxCanvas · Delivery update",
    {
      body: test
        ? "Tap to confirm this device in Bridge history."
        : "Open Bridge history to check the payment and confirm finality.",
      tag: data ? "txcanvas-" + data.receipt : "txcanvas-bridge",
      data,
      renotify: false,
    },
  );
  await acknowledge(data, "shown");
}
self.addEventListener("push", (event) => event.waitUntil(display(event)));

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Open a fresh page so current transaction forms remain untouched.
  event.waitUntil(
    Promise.all([
      self.clients.openWindow("/#bridge-history"),
      acknowledge(event.notification.data, "opened"),
    ]),
  );
});
