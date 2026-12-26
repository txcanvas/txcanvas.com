import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { deliveryFixture } from "../packages/sdk/src/layerzero-delivery-fixture";

const btn = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

for (const [asset, state, network, host] of [
  ["ETH", "cached", "Base", "mainnet.base.org"],
  ["ETH", "retried", "Base", "mainnet.base.org"],
  ["USDT0", "verified", "Arbitrum One", "arb1.arbitrum.io"],
  ["USDT0", "delivered", "Morph", "rpc-bgw.morph.network"],
] as const) {
  test(asset + " destination verification on " + network + " (" + state + ")", async ({ page, baseURL }) => {
    const f = deliveryFixture(asset, state, network === "Morph" ? "Morph" : "Arbitrum");
    const calls: string[] = [];
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (req.method() === "GET" && url.origin === new URL(baseURL!).origin) return route.continue();
      if (req.method() !== "POST" || ![host, "mainnet.optimism.io"].includes(url.host)) {
        calls.push("unexpected");
        return route.abort();
      }
      const request = req.postDataJSON();
      calls.push(request.method);
      const result = url.host === host ? f.destinationRpc(request) : f.sourceRpc(request);
      return route.fulfill({ json: { jsonrpc: "2.0", id: request.id, result } });
    });
    await page.setViewportSize({ width: 360, height: 820 });
    await page.goto("/");
    await btn(page, "Sepolia").click();
    await btn(page, "OP Mainnet").click();
    await btn(page, "Bridge").click();
    await btn(page, "Direct " + asset).click();
    await page.getByLabel(asset + " destination").selectOption(String(f.destination));
    await btn(page, "Verify on " + network).click();
    await expect(page.getByText("Verify " + asset + " arrival")).toBeVisible();
    await expect(btn(page, "Verify payment")).toHaveCount(0);
    await btn(page, network).click();
    await page.getByLabel(/Enable online tools/).check();
    await btn(page, "Go online on mainnet").click();
    await expect(page.getByLabel("Source network")).toHaveValue("10");
    await page.getByLabel("Source transaction hash").fill(f.hash);
    if (state !== "verified") await page.getByLabel(/Destination or retry hash/).fill(f.destinationHash);
    const verify = btn(page, "Verify payment");
    await expect(verify).toBeDisabled();
    await page.getByLabel(/Allow read-only checks on both/).check();
    expect(calls).toEqual([]);
    await verify.click();
    const review = page.getByRole("region", { name: "Delivery evidence" });
    const action = btn(page, "Open retry in builder");
    if (state === "retried" || state === "delivered") {
      await expect(review).toContainText("Payment verified");
      await expect(review).toContainText(asset === "ETH" ? "0.9999 ETH" : "1 USDT0");
      await expect(action).toHaveCount(0);
      await page.getByLabel("Source transaction hash").clear();
      await expect(review).not.toContainText("Payment verified");
      await expect(page.getByLabel(/Allow read-only checks on both/)).not.toBeChecked();
    } else {
      await expect(review).toContainText("Retry simulation passed");
      await expect(action).toBeDisabled();
      await expect(review).toContainText(state === "cached" ? "retryReceiveToken" : "lzReceive");
      const data = await review.locator("pre").innerText();
      if (state === "cached") expect(data.toLowerCase()).toBe(f.retryData.toLowerCase());
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByLabel(/I checked the original recipient/).check();
      await action.click();
      expect((await page.getByLabel("Destination address").inputValue()).toLowerCase()).toBe(
        (state === "cached" ? f.destinationPool : f.endpoint).toLowerCase(),
      );
      await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0");
      await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(data);
      await btn(page, "Review transaction").click();
      await expect(page.getByRole("dialog")).toContainText(
        state === "cached" ? "retryReceiveToken" : "lzReceive",
      );
      await btn(page, "Prepare signing file").click();
      for (const [field, value] of [
        ["Nonce", "3"],
        ["Gas limit", "850000"],
        ["Max fee (Gwei)", "5"],
        ["Priority fee (Gwei)", "0.1"],
      ])
        await page.getByLabel(field, { exact: true }).fill(value);
      await btn(page, "Preview signing file").click();
      const modal = page.getByRole("dialog");
      for (const type of ["JSON", "HEX"]) {
        await modal.getByRole("button", { name: type, exact: true }).click();
        const preview = await modal.locator("pre").innerText();
        const pending = page.waitForEvent("download");
        await btn(page, "Download " + type).click();
        const file = await pending;
        expect((await readFile(await file.path(), "utf8")).trim()).toBe(preview.trim());
        if (type === "JSON")
          expect(JSON.parse(preview)).toMatchObject({
            chainId: "0x" + f.destination.toString(16),
            value: "0x0",
            data,
          });
        else expect(preview).toMatch(/^0x02/);
      }
    }
    expect(calls).toContain("eth_getTransactionReceipt");
    expect(calls).not.toContain("unexpected");
    expect(calls).not.toContain("eth_sendRawTransaction");
  });
}
