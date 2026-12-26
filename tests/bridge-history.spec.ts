import { expect, test, type Page } from "@playwright/test";
import { deliveryFixture } from "../packages/sdk/src/layerzero-delivery-fixture";

const key = "txcanvas.bridge-history.v1";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const consent = (page: Page) => page.getByRole("checkbox", { name: /Allow receipt checks/ });
const f = deliveryFixture("ETH", "delivered");
async function history(page: Page, baseURL: string, archived = false) {
  const calls: string[] = [];
  let paid = false;
  await page.clock.install();
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (req.method() === "GET" && url.origin === new URL(baseURL).origin) return route.continue();
    if (req.method() !== "POST" || !["mainnet.base.org", "mainnet.optimism.io"].includes(url.host)) {
      calls.push("unexpected");
      return route.abort();
    }
    const rpc = req.postDataJSON();
    calls.push(rpc.method);
    if (archived && url.host === "mainnet.base.org") {
      if (rpc.method === "eth_blockNumber")
        return route.fulfill({ json: { jsonrpc: "2.0", id: rpc.id, result: "0x200000" } });
      if (rpc.method === "eth_getLogs" && BigInt(rpc.params[0].fromBlock) > 66n)
        return route.fulfill({ json: { jsonrpc: "2.0", id: rpc.id, result: [] } });
    }
    const result =
      url.host === "mainnet.optimism.io"
        ? f.sourceRpc(rpc)
        : rpc.method === "eth_getLogs"
          ? paid
            ? [f.destinationReceipt.logs[0]]
            : []
          : f.destinationRpc(rpc);
    return route.fulfill({ json: { jsonrpc: "2.0", id: rpc.id, result } });
  });
  await page.goto("/");
  await button(page, "Bridge").click();
  await button(page, "Bridge history").click();
  await page.getByLabel("Bridge protocol").selectOption("ETH");
  await page.getByLabel("Source network").selectOption("10");
  await page.getByLabel("Destination network").selectOption("8453");
  await page.getByLabel("Source transaction hash").fill(f.hash);
  await button(page, "Add transfer").click();
  await expect(page.getByText(f.hash, { exact: true })).toBeVisible();
  return {
    calls,
    pay: () => {
      paid = true;
    },
  };
}
async function online(page: Page) {
  await button(page, "Switch to Base").click();
  await button(page, "Base").click();
  await page.getByLabel(/Enable online tools/).check();
  await button(page, "Go online on mainnet").click();
}

test("discovers a direct ETH payment, persists only a route and hash, and reopens without authority", async ({
  page,
  baseURL,
}) => {
  const { calls, pay } = await history(page, baseURL!);
  const storage = () => page.evaluate((key) => localStorage.getItem(key), key);
  expect(await storage()).toBeNull();
  await page.getByLabel("Remember on this device").check();
  await online(page);
  await consent(page).check();
  expect(calls).toEqual([]);
  await button(page, "Start auto-tracking").click();
  await expect(page.getByText("Payment unverified", { exact: true }).first()).toBeVisible();
  await button(page, "Transfer").click();
  await expect(page.getByRole("button", { name: /Manage tracking/ })).toBeVisible();
  pay();
  await page.clock.fastForward(61_000);
  await expect(page.getByRole("button", { name: /Manage tracking/ })).toHaveCount(0);
  await button(page, "Bridge").click();
  await expect(page.getByText("Delivery verified", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(f.destinationHash, { exact: true })).toBeVisible();
  await expect(page.getByText(/Received · 0.9999 ETH/)).toBeVisible();
  expect(calls.filter((c) => c === "eth_getLogs")).toHaveLength(2);
  expect(calls).not.toContain("unexpected");
  expect(JSON.parse((await storage())!)).toEqual([
    {
      source: 10,
      destination: 8453,
      kind: "ETH",
      hash: f.hash,
      destinationHash: f.destinationHash,
      addedAt: expect.any(Number),
    },
  ]);
  await button(page, "Open Verify & retry").click();
  await expect(page.getByLabel("Source transaction hash")).toHaveValue(f.hash);
  await expect(page.getByLabel(/Destination or retry hash/)).toHaveValue(f.destinationHash);
  await expect(button(page, "Verify payment")).toBeDisabled();
  const count = calls.length;
  await page.reload();
  await button(page, "Bridge").click();
  await button(page, "Bridge history").click();
  await expect(page.getByText("Unchecked", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(f.destinationHash, { exact: true })).toBeVisible();
  await expect(page.getByText("Delivery verified", { exact: true })).toHaveCount(0);
  await page.clock.fastForward(121000);
  expect(calls).toHaveLength(count);
  await page.getByLabel("Remember on this device").uncheck();
  expect(await storage()).toBeNull();
  await button(page, "Remove transfer").click();
  await expect(page.getByText("No transfers yet")).toBeVisible();
});

test("finds an older destination outside the latest thousand blocks without Scan", async ({
  page,
  baseURL,
}) => {
  const { pay, calls } = await history(page, baseURL!, true);
  await online(page);
  pay();
  await consent(page).check();
  await button(page, "Check now").click();
  await expect(page.getByText(f.destinationHash, { exact: true })).toBeVisible({ timeout: 15000 });
  await expect(button(page, "View transfer")).toBeVisible();
  expect(calls.filter((c) => c === "eth_getLogs")).toHaveLength(2);
  expect(calls).not.toContain("unexpected");
});

test("stops polling on request, network changes and deletion", async ({ page, baseURL }) => {
  const { calls } = await history(page, baseURL!);
  await online(page);
  for (const stop of ["stop", "switch", "clear"]) {
    const count = calls.length;
    await consent(page).check();
    await button(page, "Start auto-tracking").click();
    await expect.poll(() => calls.slice(count).includes("eth_getLogs")).toBe(true);
    if (stop === "stop") await button(page, "Stop tracking").click();
    else if (stop === "switch") {
      await button(page, "Base").click();
      await button(page, "Ethereum Sepolia").click();
      await online(page);
      await expect(consent(page)).not.toBeChecked();
    } else {
      await button(page, "Clear history").click();
      await button(page, "Delete all records and stop tracking").click();
      await expect(page.getByText("No transfers yet")).toBeVisible();
    }
    const end = calls.length;
    await page.clock.fastForward(125000);
    expect(calls).toHaveLength(end);
  }
  expect(calls).not.toContain("unexpected");
});
test("linking a destination hash requires fresh consent and verifies that specific receipt", async ({
  page,
  baseURL,
}) => {
  const { calls } = await history(page, baseURL!);
  await online(page);
  await consent(page).check();
  await page.getByText("Link a destination receipt").click();
  await page.getByLabel("Destination transaction hash").fill(f.destinationHash);
  await button(page, "Save receipt").click();
  await expect(button(page, "Check now")).toBeDisabled();
  expect(calls).toHaveLength(0);
  await consent(page).check();
  await button(page, "Check now").click();
  await expect(page.getByText("Delivery verified", { exact: true }).first()).toBeVisible();
  expect(calls).not.toContain("eth_getLogs");
  expect(calls).not.toContain("unexpected");
});

async function notificationStub(page: Page, mode: "granted" | "denied" | "unsupported") {
  await page.addInitScript((choice) => {
    const store = { requests: 0, shown: [] as { title: string; body: string }[], closed: 0 };
    Object.assign(window, { alertsForTest: store });
    class Stub {
      static permission = "default";
      static async requestPermission() {
        store.requests++;
        Stub.permission = choice;
        return choice;
      }
      constructor(title: string, options: NotificationOptions) {
        if (choice === "unsupported") throw new TypeError("No desktop notifications");
        Object.assign(window, { testBrowserNotice: this });
        store.shown.push({ title, body: options.body ?? "" });
      }
      close() {
        store.closed++;
      }
    }
    Object.defineProperty(window, "Notification", { value: Stub, configurable: true });
  }, mode);
  return () =>
    page.evaluate(
      () =>
        (
          window as typeof window & {
            alertsForTest: { requests: number; shown: { title: string; body: string }[]; closed: number };
          }
        ).alertsForTest,
    );
}

test("alerts once for verified delivery, keeps browser content private and supports off-screen tracking", async ({
  page,
  baseURL,
}) => {
  const events = await notificationStub(page, "granted");
  const { pay, calls } = await history(page, baseURL!);
  await online(page);
  expect(await events()).toEqual({ requests: 0, shown: [], closed: 0 });
  await button(page, "Enable browser notifications").click();
  await expect(button(page, "Turn off browser notifications")).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByLabel(/Allow auto-tracking while/).check();
  await consent(page).check();
  await button(page, "Start auto-tracking").click();
  await expect(page.getByText("Payment unverified", { exact: true }).first()).toBeVisible();
  expect((await events()).shown).toHaveLength(0);
  await button(page, "Transfer").click();
  await page.evaluate(() => Object.defineProperty(document, "hidden", { configurable: true, value: true }));
  pay();
  await page.clock.fastForward(61000);
  await expect(button(page, "View transfer")).toBeVisible();
  const log = await events();
  expect(log.requests).toBe(1);
  expect(log.shown).toHaveLength(1);
  expect(JSON.stringify(log.shown)).not.toMatch(/0x|0\.9999|ETH|Mainnet|Base|USDT0/);
  await page.evaluate(() => Reflect.deleteProperty(document, "hidden"));
  await page.evaluate(() => {
    const notice = (window as typeof window & { testBrowserNotice: Notification }).testBrowserNotice;
    notice.onclick!.call(notice, new Event("click"));
  });
  const panel = page.getByRole("dialog", { name: "Transfer details" });
  await expect(panel).toContainText(f.destinationHash);
  await panel.getByRole("button", { name: "View in history" }).click();
  await expect(page.getByText(f.destinationHash, { exact: true })).toBeVisible();
  expect((await events()).closed).toBe(1);
  await consent(page).check();
  await button(page, "Check now").click();
  await expect(button(page, "Check now")).toBeVisible();
  expect((await events()).shown).toHaveLength(1);
  await expect(button(page, "Dismiss delivery alert")).toHaveCount(0);
  await button(page, "Turn off browser notifications").click();
  await expect(button(page, "Enable browser notifications")).toBeVisible();
  expect(calls).not.toContain("unexpected");
});

for (const mode of ["denied", "unsupported"] as const) {
  test("in-app alerts survive " + mode + " browser notifications", async ({ page, baseURL }) => {
    const events = await notificationStub(page, mode);
    const { pay } = await history(page, baseURL!);
    await online(page);
    await button(page, "Enable browser notifications").click();
    pay();
    await consent(page).check();
    await button(page, "Check now").click();
    await expect(page.getByText(/In-app alerts still work|or use in-app alerts/)).toBeVisible();
    await expect(button(page, "View transfer")).toBeVisible();
    await expect(page.getByText("Delivery verified", { exact: true }).first()).toBeVisible();
    await button(page, "Dismiss delivery alert").click();
    await expect(button(page, "View transfer")).toHaveCount(0);
    expect((await events()).shown).toHaveLength(0);
  });
}

test("hidden tabs wait for visibility by default and cancellation prevents an alert", async ({
  page,
  baseURL,
}) => {
  const { pay, calls } = await history(page, baseURL!);
  await online(page);
  await consent(page).check();
  await button(page, "Start auto-tracking").click();
  await expect(page.getByText("Payment unverified", { exact: true }).first()).toBeVisible();
  const count = calls.length;
  await page.evaluate(() => Object.defineProperty(document, "hidden", { configurable: true, value: true }));
  pay();
  await page.clock.fastForward(90000);
  expect(calls).toHaveLength(count);
  await button(page, "Stop tracking").click();
  await page.evaluate(() => Reflect.deleteProperty(document, "hidden"));
  await page.clock.fastForward(90000);
  expect(calls).toHaveLength(count);
  await expect(button(page, "View transfer")).toHaveCount(0);
});
