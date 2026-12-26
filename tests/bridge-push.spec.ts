import { expect, test, type Page } from "@playwright/test";

const hash = "0x" + "a1".repeat(32);
const receipt = "0x" + "b2".repeat(32);
const token = "txcanvas.bridge-push.v1";
const history = "txcanvas.bridge-history.v1";
const endpoint = "https://fcm.googleapis.com/fcm/send/" + "x".repeat(120);
const keys = {
  p256dh: Buffer.from([4, ...Array(64).fill(3)]).toString("base64url"),
  auth: Buffer.alloc(16, 6).toString("base64url"),
};
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const consent = (page: Page) => page.getByLabel(/Allow receipt checks/);
const server = (page: Page) => page.getByLabel(/Allow TxCanvas to store/);
const start = (page: Page) => button(page, "Start background push");

async function mockDevice(page: Page, baseURL: string, grant = true, failStart = false) {
  const calls: { body: Record<string, unknown>; auth?: string }[] = [];
  const unexpected: string[] = [];
  const state = {
    paid: false,
    failStop: false,
    notice: { push: "accepted" } as Record<string, unknown>,
    test: { push: "accepted", attempts: 1 } as Record<string, unknown>,
  };
  let testExpires: number | undefined;
  let watch: Record<string, unknown> | undefined;
  await page.context().addInitScript(
    ({ endpoint, grant, keys }) => {
      class Notice {
        static permission = "default";
        static async requestPermission() {
          sessionStorage.setItem("requested", "yes");
          return (Notice.permission = grant ? "granted" : "denied");
        }
      }
      const subscription = {
        endpoint,
        toJSON: () => ({ keys }),
        options: { applicationServerKey: new Uint8Array([4, ...Array(64).fill(0)]).buffer },
        unsubscribe: async () => sessionStorage.setItem("unsubscribed", "yes"),
      };
      let subscribed = !!localStorage.getItem("txcanvas.bridge-push.v1");
      const pushManager = {
        getSubscription: async () => (subscribed ? subscription : null),
        subscribe: async ({
          userVisibleOnly,
          applicationServerKey,
        }: {
          userVisibleOnly: boolean;
          applicationServerKey: Uint8Array;
        }) => {
          if (!userVisibleOnly || applicationServerKey.byteLength !== 65 || applicationServerKey[0] !== 4)
            throw new Error("Expected a user-visible push subscription with the configured key.");
          subscribed = true;
          sessionStorage.setItem("subscribed", "yes");
          return sessionStorage.getItem("unsubscribed")
            ? { ...subscription, endpoint: endpoint + "new" }
            : subscription;
        },
      };
      const serviceWorker = Object.assign(new EventTarget(), {
        register: async (path: string) => sessionStorage.setItem("registered", path),
        ready: Promise.resolve({ pushManager }),
        getRegistration: async () => ({ pushManager }),
      });
      Object.defineProperty(window, "Notification", { value: Notice });
      Object.defineProperty(navigator, "serviceWorker", { value: serviceWorker });
    },
    { endpoint, grant, keys },
  );
  await page.context().route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== new URL(baseURL).origin) {
      unexpected.push(url.origin);
      return route.abort();
    }
    if (req.method() === "GET") return route.continue();
    if (req.method() !== "POST" || url.pathname !== "/api/bridge-watch" || url.search) {
      unexpected.push(req.url());
      return route.abort();
    }
    const body = req.postDataJSON();
    calls.push({ body, auth: req.headers().authorization });
    if (body.action === "key")
      return route.fulfill({
        json: { publicKey: Buffer.from([4, ...Array(64).fill(0)]).toString("base64url") },
      });
    if (body.action === "test") testExpires = Date.now() + 900000;
    if (body.action === "dismiss-test" || body.action === "clear") testExpires = undefined;
    if (body.action === "retry") state.notice = { push: "accepted", attempts: 1 };
    if (body.action === "start") {
      watch = { transfer: body.transfer, state: "watching", scan: body.scan, expires: Date.now() + 3600000 };
      if (failStart) return route.abort();
    }
    if (body.action === "clear" || body.action === "stop") {
      if (state.failStop) return route.fulfill({ status: 503, json: { error: "sensitive test detail" } });
      watch = undefined;
    }
    if (watch && state.paid) {
      watch = {
        scan: watch.scan,
        expires: watch.expires,
        state: "delivered",
        ...state.notice,
        checked: Date.now(),
        transfer: { ...(watch.transfer as object), destinationHash: receipt },
      };
    }
    return route.fulfill({
      json: {
        watches: watch ? [watch] : [],
        test: testExpires ? { ...state.test, expires: testExpires } : undefined,
      },
    });
  });
  await page.goto("/#bridge-history");
  return { calls, state, unexpected };
}

async function setup(page: Page, baseURL: string, grant = true, failStart = false) {
  const { calls, state, unexpected } = await mockDevice(page, baseURL, grant, failStart);
  await page.getByLabel("Bridge protocol").selectOption("ETH");
  await page.getByLabel("Source network").selectOption("10");
  await page.getByLabel("Destination network").selectOption("8453");
  await page.getByLabel("Source transaction hash").fill(hash);
  await button(page, "Add transfer").click();
  await button(page, "Switch to Base").click();
  await expect(start(page)).toHaveCount(0);
  await button(page, "Base").click();
  await page.getByLabel(/Enable online tools/).check();
  await button(page, "Go online on mainnet").click();
  await expect(start(page)).toHaveCount(0);
  await page.getByLabel("Remember on this device").check();
  await consent(page).check();
  await expect(start(page)).toBeDisabled();
  await server(page).check();
  expect(await page.evaluate(() => sessionStorage.getItem("requested"))).toBeNull();
  expect(calls).toEqual([]);
  await start(page).click();
  return { calls, state, unexpected };
}

test("closed-page push needs separate consent and restores a receipt hint without local verification", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 360, height: 840 });
  const { calls, state, unexpected } = await setup(page, baseURL!);
  await expect(button(page, "Stop push")).toBeVisible();
  const secret = await page.evaluate((k) => localStorage.getItem(k), token);
  expect(secret).toMatch(/^[a-f0-9]{64}$/);
  expect(await page.evaluate(() => sessionStorage.getItem("registered"))).toBe("/bridge-push.js");
  expect(await page.evaluate(() => sessionStorage.getItem("subscribed"))).toBe("yes");
  expect(calls).toEqual([
    { body: { action: "key" }, auth: undefined },
    {
      body: {
        action: "start",
        transfer: { kind: "ETH", source: 10, destination: 8453, addedAt: expect.any(Number), hash },
        endpoint,
        keys,
        confirmed: true,
        scan: false,
      },
      auth: "Bearer " + secret,
    },
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const context = page.context();
  await page.close();
  state.paid = true;
  const next = await context.newPage();
  await next.goto("/#bridge-history");
  await expect(button(next, "Use receipt hint")).toBeVisible();
  await expect(next.getByText(/Push service accepted/)).toBeVisible();
  await expect(button(next, "Sepolia")).toBeVisible();
  await expect(next.getByText("Delivery verified", { exact: true })).toHaveCount(0);
  await button(next, "Use receipt hint").click();
  await expect(next.locator("#transfer-details").getByText(receipt)).toBeVisible();
  await expect(next.locator("#transfer-details").getByText("Unchecked")).toBeVisible();
  await button(next, "Remove result").click();
  await expect(button(next, "Remove result")).toHaveCount(0);
  await expect.poll(() => next.evaluate((k) => localStorage.getItem(k), token)).toBeNull();
  expect(calls.at(-1)).toEqual({ body: { action: "stop", key: "10-" + hash }, auth: "Bearer " + secret });
  expect(unexpected).toEqual([]);
});

test("a lost start and failed clear preserve control, and acknowledged cancellation erases saved records", async ({
  page,
  baseURL,
}) => {
  const { state, unexpected } = await setup(page, baseURL!, true, true);
  await expect(page.getByText(/Could not confirm push setup/).first()).toBeVisible();
  await button(page, "Refresh push status").click();
  await expect(button(page, "Stop push")).toBeVisible();
  state.failStop = true;
  await button(page, "Clear history").click();
  await button(page, "Delete all records and stop tracking").click();
  await expect(page.getByText(/stop was not confirmed/).first()).toBeVisible();
  await expect(page.getByText("sensitive test detail")).toHaveCount(0);
  const stored = () => page.evaluate((keys) => keys.map((k) => localStorage.getItem(k)), [token, history]);
  expect(await stored()).toEqual([expect.any(String), expect.any(String)]);
  state.failStop = false;
  await button(page, "Clear history").click();
  await button(page, "Delete all records and stop tracking").click();
  await expect(page.getByText("No transfers yet")).toBeVisible();
  expect(await stored()).toEqual([null, null]);
  expect(await page.evaluate(() => sessionStorage.getItem("unsubscribed"))).toBe("yes");
  expect(unexpected).toEqual([]);
});

test("denied push permission shares no data and keeps in-tab tools available", async ({ page, baseURL }) => {
  const { calls, unexpected } = await setup(page, baseURL!, false);
  await expect(page.getByText(/Push permission was not granted/).first()).toBeVisible();
  expect(calls).toEqual([]);
  expect(await page.evaluate((k) => localStorage.getItem(k), token)).toBeNull();
  await consent(page).check();
  await expect(button(page, "Check now")).toBeEnabled();
  expect(unexpected).toEqual([]);
});

test("turning off device storage cancels background watches and keeps this tab usable", async ({
  page,
  baseURL,
}) => {
  const { calls, unexpected } = await setup(page, baseURL!);
  await expect(button(page, "Stop push")).toBeVisible();
  await page.getByLabel("Remember on this device").click();
  await expect(page.getByLabel("Remember on this device")).not.toBeChecked();
  await expect(button(page, "Stop push")).toHaveCount(0);
  await expect(page.locator("#transfer-details").getByText(hash)).toBeVisible();
  expect(calls.at(-1)?.body).toEqual({ action: "clear" });
  expect(
    await page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), [token, history]),
  ).toEqual([null, null]);
  expect(unexpected).toEqual([]);
});

test("test push works without a transfer, distinguishes display and opening, and cleans up", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 360, height: 840 });
  const { calls, state, unexpected } = await mockDevice(page, baseURL!);
  const send = button(page, "Send test push");
  await expect(send).toBeDisabled();
  await expect(page.getByLabel("Remember on this device")).not.toBeChecked();
  await page.getByLabel(/Share this browser’s push subscription/).check();
  expect(calls).toEqual([]);
  await send.click();
  await expect(page.getByText(/Push service accepted/)).toBeVisible();
  await expect(page.getByText(/Browser displayed/)).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), history)).toBeNull();
  expect(calls.map((c) => c.body)).toEqual([
    { action: "key" },
    { action: "test", confirmed: true, endpoint, keys },
  ]);
  expect(calls[1].auth).toMatch(/^Bearer [a-f0-9]{64}$/);
  state.test = { push: "shown", shownAt: Date.now(), attempts: 1 };
  await expect(page.getByText(/Browser displayed/)).toBeVisible({ timeout: 10000 });
  await expect(page.getByText(/Notification opened/)).toHaveCount(0);
  state.test = { ...state.test, push: "opened", openedAt: Date.now() };
  await page.goto("/#bridge-history");
  await page.reload();
  await expect(page.getByText(/Notification opened/)).toBeVisible();
  await expect(page.getByText("No transfers yet")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button(page, "Clear push test").click();
  await expect(send).toBeDisabled();
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), token)).toBeNull();
  expect(calls.at(-1)?.body).toEqual({ action: "dismiss-test" });
  expect(unexpected).toEqual([]);
});

test("notification retry renews a revoked subscription and never initiates a new transfer", async ({
  page,
  baseURL,
}) => {
  const { calls, state, unexpected } = await setup(page, baseURL!);
  await expect(button(page, "Stop push")).toBeVisible();
  state.paid = true;
  state.notice = { push: "pending", attempts: 2, pushError: "transient", nextPush: Date.now() + 60000 };
  await button(page, "Refresh push status").click();
  await expect(page.getByText(/Retry scheduled/)).toBeVisible();
  await expect(page.getByText(/2 attempts.*Next attempt/)).toBeVisible();
  const retry = button(page, "Retry notification");
  await expect(retry).toHaveCount(0);
  state.notice = { push: "unavailable", pushError: "subscription", canRetry: true, attempts: 3 };
  await button(page, "Refresh push status").click();
  await expect(retry).toBeDisabled();
  await expect(page.getByText(/subscription is no longer valid/)).toBeVisible();
  await page.getByLabel(/retry only this alert/).check();
  const before = calls.length;
  await retry.click();
  await expect(page.getByText(/Push service accepted/)).toBeVisible();
  await expect(retry).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("unsubscribed"))).toBe("yes");
  expect(calls.slice(before).map((c) => c.body)).toEqual([
    { action: "key" },
    {
      action: "retry",
      key: "10-" + hash,
      confirmed: true,
      keys,
      previousEndpoint: endpoint,
      endpoint: endpoint + "new",
    },
  ]);
  await expect(button(page, "Use receipt hint")).toBeVisible();
  expect(unexpected).toEqual([]);
});

test("a device test and a watch can be managed independently", async ({ page, baseURL }) => {
  const { calls, unexpected } = await setup(page, baseURL!);
  await expect(button(page, "Stop push")).toBeVisible();
  const secret = await page.evaluate((k) => localStorage.getItem(k), token);
  await page.getByLabel(/Share this browser’s push subscription/).check();
  await button(page, "Send test push").click();
  await expect(button(page, "Clear push test")).toBeVisible();
  await button(page, "Stop push").click();
  await expect(button(page, "Stop push")).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), token)).toBe(secret);
  await expect(button(page, "Clear push test")).toBeVisible();
  await button(page, "Clear push test").click();
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), token)).toBeNull();
  expect(calls.at(-1)?.body).toEqual({ action: "dismiss-test" });
  expect(unexpected).toEqual([]);
});

test("an unconfirmed alert requires an explicit retry, and clearing a test keeps the saved watch", async ({
  page,
  baseURL,
}) => {
  const { calls, state, unexpected } = await setup(page, baseURL!);
  await expect(button(page, "Stop push")).toBeVisible();
  state.paid = true;
  state.notice = { push: "unconfirmed", attempts: 1, pushError: "timeout", canRetry: false };
  await page.getByLabel(/Share this browser’s push subscription/).check();
  await button(page, "Send test push").click();
  await expect(page.getByText(/Device delivery unconfirmed/)).toBeVisible();
  const retry = button(page, "Retry notification");
  await expect(retry).toHaveCount(0);
  state.notice.canRetry = true;
  await button(page, "Clear push test").click();
  await expect(retry).toBeDisabled();
  await page.getByLabel(/retry only this alert/).check();
  await retry.click();
  await expect(page.getByText(/Push service accepted/)).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("unsubscribed"))).toBeNull();
  expect(calls.at(-1)?.body).toEqual({ action: "retry", key: "10-" + hash, endpoint, keys, confirmed: true });
  expect(unexpected).toEqual([]);
});

test("removing an unrelated transfer during a device test keeps its hash local", async ({
  page,
  baseURL,
}) => {
  const { calls, unexpected } = await mockDevice(page, baseURL!);
  await page.getByLabel(/Share this browser’s push subscription/).check();
  await button(page, "Send test push").click();
  await expect(button(page, "Clear push test")).toBeVisible();
  await page.getByLabel("Source transaction hash").fill(hash);
  await button(page, "Add transfer").click();
  await button(page, "Remove transfer").click();
  await expect(page.getByText("No transfers yet")).toBeVisible();
  await expect(button(page, "Clear push test")).toBeVisible();
  expect(JSON.stringify(calls)).not.toContain(hash);
  expect(unexpected).toEqual([]);
});

test("the push worker privately reports display and opening and supports old subscriptions", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/bridge-push.js");
    await navigator.serviceWorker.ready;
  });
  const worker = page
    .context()
    .serviceWorkers()
    .find((w) => new URL(w.url()).pathname === "/bridge-push.js")!;
  const device = "a".repeat(64);
  const { notices, opened, acks, resumed } = await worker.evaluate(async (device) => {
    const notices: { title: string; body?: string }[] = [];
    const opened: string[] = [];
    const acks: unknown[] = [];
    const resumed: unknown[] = [];
    const scope = self as unknown as {
      registration: ServiceWorkerRegistration;
      clients: { openWindow: (url: string) => Promise<{ url: string }> };
    };
    let data: unknown;
    scope.registration.showNotification = async (title, options) => {
      notices.push({ title, body: options?.body });
      data = options?.data;
    };
    scope.clients.openWindow = async (url) => {
      opened.push(url);
      return { url };
    };
    self.fetch = async (input, init) => {
      const req = new Request(input, init);
      if (
        req.url !== self.location.origin + "/api/bridge-watch" ||
        req.method !== "POST" ||
        req.headers.has("authorization") ||
        req.credentials !== "omit"
      )
        throw new Error("Unexpected callback");
      acks.push(await req.json());
      if (acks.length === 1) return new Response(null, { status: 503 });
      return Response.json({ ok: true });
    };
    async function dispatch(name: string, payload?: unknown) {
      const pending: Promise<void>[] = [];
      self.dispatchEvent(
        Object.assign(new Event(name), {
          waitUntil: (p: Promise<void>) => pending.push(p),
          data: payload ? { text: () => JSON.stringify(payload), json: () => payload } : null,
          notification: { close() {}, data },
        }),
      );
      await Promise.all(pending);
    }
    await dispatch("push");
    await dispatch("notificationclick");
    for (const type of ["test", "delivery"]) {
      const receipt = (type === "test" ? "b" : "c").repeat(32);
      await dispatch("push", { v: 1, type, device, receipt, link: (type === "test" ? "e" : "f").repeat(32) });
      await dispatch("notificationclick");
    }
    // A mobile browser may reuse the app without updating its location.
    scope.clients.openWindow = async () => ({
      url: self.location.origin + "/",
      postMessage: (message: unknown) => resumed.push(message),
    });
    await dispatch("notificationclick");
    scope.registration.showNotification = async () => {
      throw new Error("Declined");
    };
    await dispatch("push", { v: 1, type: "test", device, receipt: "d".repeat(32) }).catch(() => undefined);
    return { notices, opened, acks, resumed };
  }, device);
  expect(notices).toHaveLength(3);
  expect(notices[1].title).toContain("Test notification");
  expect(notices[2].title).toContain("Delivery update");
  expect(JSON.stringify(notices)).not.toMatch(/0x|ETH|Mainnet|Base|USDT0|[abc]{32}/);
  const base = new URL(page.url()).origin + "/#bridge-history";
  expect(opened).toEqual([base, base + "/test/" + "e".repeat(32), base + "/delivery/" + "f".repeat(32)]);
  expect(JSON.stringify(opened)).not.toMatch(/0x|[abc]{32}/);
  const expected = ["b", "c"].flatMap((c) =>
    ["shown", "opened"].map((stage) => ({ action: "ack", device, receipt: c.repeat(32), stage })),
  );
  expect(acks).toEqual([expected[0], ...expected, expected.at(-1)]);
  expect(resumed).toEqual([
    { type: "txcanvas-open-notice", fragment: "#bridge-history/delivery/" + "f".repeat(32) },
  ]);
});
