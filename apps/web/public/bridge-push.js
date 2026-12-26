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

function reference(data) {
  return typeof data?.link === "string" && /^[0-9a-f]{32}$/.test(data.link) && data.link !== data.receipt
    ? data.link
    : undefined;
}

async function display(event) {
  let data;
  try {
    const parsed = event.data?.json();
    if (valid(parsed))
      data = {
        link: reference(parsed),
        v: 1,
        type: parsed.type,
        device: parsed.device,
        receipt: parsed.receipt,
      };
  } catch {
    /* Older subscriptions receive a generic update. */
  }
  const test = data?.type === "test";
  await self.registration.showNotification(
    test ? "TxCanvas · Test notification" : "TxCanvas · Delivery update",
    {
      body: test
        ? "Tap to confirm this device and view test details."
        : "Tap to review this transfer and check the payment.",
      tag: data ? "txcanvas-" + data.receipt : "txcanvas-bridge",
      data,
      renotify: false,
    },
  );
  await acknowledge(data, "shown");
}
self.addEventListener("push", (event) => event.waitUntil(display(event)));

async function openNotice(data) {
  // Invoke openWindow while the click's user activation is still available.
  // The fragment never includes a receipt capability, hash or arbitrary URL.
  const link = valid(data) && reference(data);
  const fragment = link ? "#bridge-history/" + data.type + "/" + link : "#bridge-history";
  try {
    const client = await self.clients.openWindow(self.location.origin + "/" + fragment);
    if (client) {
      // Some installed apps resume an existing window without navigating.
      if (link && !client.url.endsWith(fragment))
        client.postMessage({ type: "txcanvas-open-notice", fragment });
      return;
    }
  } catch {
    /* If opening is unavailable, try a running same-origin client. */
  }
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const client = clients.find((c) => c.url.startsWith(self.location.origin + "/"));
  if (client) {
    client.postMessage({ type: "txcanvas-open-notice", fragment });
    await client.focus();
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data;
  event.waitUntil(Promise.all([openNotice(data), acknowledge(data, "opened")]));
});
