import { expect, test, type Page } from "@playwright/test";

const hash = "0x" + "a1".repeat(32);
const receipt = "0x" + "b2".repeat(32);
const token = "txcanvas.bridge-push.v1";
const history = "txcanvas.bridge-history.v1";
const endpoint = "https://fcm.googleapis.com/fcm/send/" + "x".repeat(120);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const consent = (page: Page) => page.getByLabel(/Allow receipt checks/);
const server = (page: Page) => page.getByLabel(/Allow TxCanvas to store/);
const start = (page: Page) => button(page, "Start background push");

async function setup(page: Page, baseURL: string, grant = true, failStart = false) {
  const calls: { body: Record<string, unknown>; auth?: string }[] = [];
  const unexpected: string[] = [];
  const state = { paid: false, failStop: false };
  let watch: Record<string, unknown> | undefined;
  await page.context().addInitScript(
    ({ endpoint, grant }) => {
      class Notice {
        static permission = "default";
        static async requestPermission() {
          sessionStorage.setItem("requested", "yes");
          return (Notice.permission = grant ? "granted" : "denied");
        }
      }
      const subscription = {
        endpoint,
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
          return subscription;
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
    { endpoint, grant },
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
        ...watch,
        state: "delivered",
        push: "accepted",
        checked: Date.now(),
        transfer: { ...(watch.transfer as object), destinationHash: receipt },
      };
    }
    return route.fulfill({ json: { watches: watch ? [watch] : [] } });
  });
  await page.goto("/#bridge-history");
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

test("the push worker shows only a generic notice and opens a clean history page", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/bridge-push.js");
    await navigator.serviceWorker.ready;
  });
  const worker = page
    .context()
    .serviceWorkers()
    .find((w) => new URL(w.url()).pathname === "/bridge-push.js")!;
  const { shown, opened } = await worker.evaluate(async (hash) => {
    const shown: unknown[] = [];
    const opened: string[] = [];
    const scope = self as unknown as {
      registration: ServiceWorkerRegistration;
      clients: { openWindow: (url: string) => Promise<void> };
    };
    scope.registration.showNotification = async (...args) => {
      shown.push(args);
    };
    scope.clients.openWindow = async (url) => {
      opened.push(url);
    };
    async function dispatch(name: string) {
      let done = Promise.resolve();
      self.dispatchEvent(
        Object.assign(new Event(name), {
          waitUntil: (promise: Promise<void>) => {
            done = promise;
          },
          data: { text: () => hash },
          notification: { close: () => {}, data: "https://example.com" },
        }),
      );
      await done;
    }
    await dispatch("push");
    await dispatch("notificationclick");
    return { shown, opened };
  }, hash);
  expect(shown).toHaveLength(1);
  expect(JSON.stringify(shown)).not.toMatch(/0x|ETH|Mainnet|Base|USDT0/);
  expect(opened).toEqual(["/#bridge-history"]);
});
