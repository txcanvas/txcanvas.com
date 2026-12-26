import { expect, test } from "@playwright/test";
import { arbitrumFixture } from "../packages/sdk/src/fixtures/arb-withdrawal";

for (const token of [false, true]) {
  const title = token ? "Arbitrum One WBTC to Ethereum Mainnet" : "Arbitrum Sepolia ETH to Ethereum Sepolia";
  test("reviews and opens the exact claim for " + title, async ({ page, baseURL }) => {
    const { input, outbox, data, replyL1, replyL2, recipient, calls } = arbitrumFixture(
      token ? 42161 : 421614,
      token,
    );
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
    if (token) {
      const header = page.getByRole("banner");
      const menu = page.getByRole("dialog", { name: "Network" });
      await header.getByRole("button", { name: "Sepolia", exact: true }).click();
      await menu.getByRole("button", { name: "Ethereum Mainnet", exact: true }).click();
      await header.getByRole("button", { name: "Mainnet", exact: true }).click();
      await menu.getByRole("checkbox", { name: /Enable online tools/ }).check();
      await menu.getByRole("button", { name: "Go online on mainnet" }).click();
    }
    await button("Bridge").click();
    await button("Track & claim").click();
    await page.getByLabel("Withdrawal network").selectOption(String(input.chainId));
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
    if (token) {
      await expect(status).toContainText("1.23456789 WBTC");
      await expect(status).toContainText("Gateway exit number");
      await expect(status).toContainText(/0xa3a7b6f88361f48403514059f1f16c8e78d60eec/i);
    }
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
}
