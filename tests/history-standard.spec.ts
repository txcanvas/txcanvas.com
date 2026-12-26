import { expect, test } from "@playwright/test";
import { standardFixture } from "../packages/sdk/src/standard-delivery-fixture";

test("Bridge history tracks a Standard Bridge deposit only after consent and stops after payment", async ({
  page,
  baseURL,
}) => {
  const pending = standardFixture("USDC.e", "deposit", "pending");
  const paid = standardFixture("USDC.e");
  let ready = false;
  const requests: string[] = [];
  const destinations: string[] = [];
  await page.clock.install();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET" && url.origin === new URL(baseURL!).origin) return route.continue();
    const source = url.origin === "https://ethereum-rpc.publicnode.com";
    if (req.method() !== "POST" || (!source && url.origin !== "https://mainnet.optimism.io")) {
      requests.push("unexpected");
      return route.abort();
    }
    const request = req.postDataJSON();
    requests.push(request.method);
    if (!source && request.method === "eth_getTransactionReceipt") destinations.push(request.params[0]);
    const fixture = ready ? paid : pending;
    const result = source ? fixture.sourceRpc(request) : fixture.destinationRpc(request);
    return route.fulfill({ json: { jsonrpc: "2.0", id: request.id, result } });
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await button("Sepolia").click();
  await button("OP Mainnet").click();
  await button("OP Mainnet").click();
  await page.getByLabel(/Enable online tools/).check();
  await button("Go online on mainnet").click();
  await button("Bridge").click();
  await button("Bridge history").click();
  await page.getByLabel("Bridge protocol").selectOption("standard");
  await page.getByLabel("Source network").selectOption("1");
  await page.getByLabel("Destination network").selectOption("10");
  await page.getByLabel("Source transaction hash").fill(paid.hash);
  await button("Add transfer").click();
  await expect(button("Start auto-tracking")).toBeDisabled();
  await page.getByRole("checkbox", { name: /Allow receipt checks/ }).check();
  expect(requests).toEqual([]);
  await button("Start auto-tracking").click();
  await expect(page.getByText(/Waiting for the L2 deposit receipt/)).toBeVisible();
  await expect(button("Stop tracking")).toBeVisible();
  expect(destinations).toEqual([paid.destinationHash]);
  await page.clock.fastForward(20_000);
  expect(destinations).toHaveLength(1);
  ready = true;
  await page.clock.fastForward(41_000);
  await expect(page.getByText("Delivery verified", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/12\.345678 USDC\.e/).first()).toBeVisible();
  await expect(page.getByText(paid.recipient)).toBeVisible();
  await expect(page.getByText(paid.destinationHash, { exact: true })).toBeVisible();
  await expect(button("Stop tracking")).toHaveCount(0);
  expect(destinations).toEqual([paid.destinationHash, paid.destinationHash]);
  expect(requests).not.toContain("unexpected");
  const count = requests.length;
  await page.clock.fastForward(121_000);
  expect(requests).toHaveLength(count);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
