/* global self */
// No fetch interception or cache. An empty push carries no transaction data.
self.addEventListener("push", (event) => {
  event.waitUntil(
    Promise.all([
      self.registration.showNotification("TxCanvas · Delivery update", {
        body: "Open Bridge history to check the payment and confirm finality.",
        tag: "txcanvas-bridge",
      }),
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((pages) => {
        for (const page of pages) page.postMessage("txcanvas-bridge-update");
      }),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Leave existing transaction forms and drafts untouched.
  event.waitUntil(self.clients.openWindow("/#bridge-history"));
});
