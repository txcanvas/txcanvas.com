import { expect, test } from "@playwright/test";
import { arbitrumFixture } from "../packages/sdk/src/fixtures/arb-withdrawal";

test("checks an Arbitrum Sepolia ETH withdrawal and hands off the exact Ethereum Sepolia claim", async ({
  page,
  baseURL,
}) => {
  const { input, outbox, data, replyL1, replyL2, recipient, calls } = arbitrumFixture();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const requests: string[] = [];
  let parentUrl = "";
  let sourceUrl = "";
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL!).origin) {
      return route.continue();
    }
    const url = request.url();
    requests.push(url);
    if (request.method() !== "POST" || (url !== parentUrl && url !== sourceUrl)) return route.abort();
    const body = request.postDataJSON();
    const result = url === sourceUrl ? replyL2(body) : replyL1(body);
    return route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { jsonrpc: "2.0", id: body.id, result },
    });
  });
  await page.goto("/");
  await button("Bridge").click();
  await button("Track & claim").click();
  await page.getByLabel("Withdrawal network").selectOption("421614");
  await page.getByLabel("L2 withdrawal transaction hash").fill(input.hash);
  const endpoint = async (label: string) => {
    const address = await page.getByText(label, { exact: true }).locator("..").locator("code").innerText();
    return new URL(address).href;
  };
  parentUrl = await endpoint("L1 RPC");
  sourceUrl = await endpoint("L2 RPC");
  expect(parentUrl).not.toEqual(sourceUrl);
  await expect(button("Check status")).toBeDisabled();
  await page.getByRole("checkbox", { name: "Allow read-only checks on both networks." }).check();
  expect(requests).toEqual([]);
  await button("Check status").click();
  const status = page.getByRole("region", { name: "Withdrawal status" });
  await expect(status.getByRole("heading", { name: "Ready to claim" })).toBeVisible();
  await expect(status).toContainText(recipient);
  await status.getByText("L1 calldata", { exact: true }).click();
  await expect(status.locator("pre")).toHaveText(data);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  expect(calls.slice(0, 2).map((call) => call.method)).toEqual(["eth_chainId", "eth_chainId"]);
  const lookups = requests.length;
  await button("Open claim in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(new RegExp("^" + outbox + "$", "i"));
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0");
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(data);
  expect(requests).toHaveLength(lookups);
});
