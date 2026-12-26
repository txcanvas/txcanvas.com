import { expect, test, type Page } from "@playwright/test";
import { deliveryFixture } from "../packages/sdk/src/layerzero-delivery-fixture";

const key = "txcanvas.bridge-history.v1";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const consent = (page: Page) => page.getByRole("checkbox", { name: /Allow receipt checks/ });
const f = deliveryFixture("ETH", "delivered");
async function history(page: Page, baseURL: string) {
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
    { source: 10, destination: 8453, kind: "ETH", hash: f.hash, addedAt: expect.any(Number) },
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
  await expect(page.getByText(f.destinationHash, { exact: true })).toHaveCount(0);
  await page.clock.fastForward(121000);
  expect(calls).toHaveLength(count);
  await page.getByLabel("Remember on this device").uncheck();
  expect(await storage()).toBeNull();
  await button(page, "Remove transfer").click();
  await expect(page.getByText("No transfers yet")).toBeVisible();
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
