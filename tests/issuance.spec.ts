import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const proxy = "0x4e59b44847b379578588920ca78fbf26c0b4956c";
const expected = "0x5AA7da5F2b707f72393a6596f1fEDF5231D18196";

for (const mainnet of [false, true]) {
  test(
    "reviews fixed supply and opens the exact CREATE2 payload in Builder on " +
      (mainnet ? "offline mainnet" : "Sepolia"),
    async ({ page, baseURL }) => {
      const requests: string[] = [];
      await page.route("**/*", async (route) => {
        const request = route.request();
        if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL!).origin)
          return route.continue();
        requests.push(request.url());
        await route.abort();
      });
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto("/");
      if (mainnet) {
        await page
          .getByRole("banner")
          .getByRole("button", { name: /Sepolia/ })
          .click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: /Ethereum Mainnet/ })
          .click();
      }
      await button(page, "Issue token").click();
      await button(page, "Use example").click();
      const preview = page.getByRole("region", { name: "Token preview" });
      await button(page, "Preview token").click();
      await expect(preview).toContainText(expected);
      await expect(button(page, "Check deployment")).toHaveCount(mainnet ? 0 : 1);
      await expect(preview).toContainText(mainnet ? "Ethereum Mainnet" : "Ethereum Sepolia");
      await expect(preview).toContainText("123456789");
      await expect(preview).toContainText("123.456789 EXT");
      await button(page, "Generate salt").click();
      await expect(button(page, "Open in builder")).toHaveCount(0);
      await button(page, "Preview token").click();
      await expect(preview).not.toContainText(expected);
      await page.getByLabel("Initial supply (tokens)").fill("0.0000001");
      await button(page, "Preview token").click();
      await expect(page.locator("form").getByRole("alert")).toContainText("Initial supply");
      await expect(button(page, "Open in builder")).toHaveCount(0);
      await button(page, "Use example").click();
      await button(page, "Preview token").click();
      await preview.getByText("Factory calldata", { exact: true }).click();
      const data = await preview.locator("pre").innerText();
      expect(data.startsWith("0x" + "01".repeat(32))).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
      await button(page, "Open in builder").click();
      await expect(page.getByLabel("Destination address")).toHaveValue(new RegExp("^" + proxy + "$", "i"));
      await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(data);
      expect(requests).toEqual([]);
    },
  );
}

test("checks the proxy only on demand and blocks mismatched or occupied deployments", async ({
  page,
  baseURL,
}) => {
  const runtime =
    "0x7f" + "ff".repeat(31) + "e03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3";
  let mode = "wrong chain";
  const calls: string[] = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL!).origin)
      return route.continue();
    const { id, method, params } = request.postDataJSON();
    calls.push(method);
    let result: string;
    if (method === "eth_chainId") result = mode === "wrong chain" ? "0x1" : "0xaa36a7";
    else if (method === "eth_blockNumber") result = "0x7b";
    else if (params[1] === "0x7b" && params[0].toLowerCase() === proxy && method === "eth_getCode")
      result = mode === "mismatch" ? "0x" : runtime;
    else if (
      params[1] === "0x7b" &&
      params[0].toLowerCase() === expected.toLowerCase() &&
      method === "eth_getCode"
    )
      result = "0x";
    else if (
      params[1] === "0x7b" &&
      params[0].toLowerCase() === expected.toLowerCase() &&
      method === "eth_getTransactionCount"
    )
      result = mode === "occupied" ? "0x1" : "0x0";
    else return route.abort();
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { id, jsonrpc: "2.0", result },
    });
  });
  await page.goto("/");
  await button(page, "Issue token").click();
  await button(page, "Use example").click();
  await button(page, "Preview token").click();
  const preview = page.getByRole("region", { name: "Token preview" });
  const check = button(page, "Check deployment");
  const open = button(page, "Open in builder");
  expect(calls).toEqual([]);
  await check.click();
  await expect(preview.getByRole("alert")).toContainText("Check failed");
  await expect(open).toBeDisabled();
  expect(calls).toEqual(["eth_chainId"]);
  mode = "mismatch";
  await check.click();
  await expect(preview.getByRole("alert")).toContainText("proxy code does not match");
  await expect(open).toBeDisabled();
  mode = "occupied";
  await check.click();
  await expect(preview.getByRole("alert")).toContainText("address is occupied");
  await expect(open).toBeDisabled();
  mode = "available";
  await check.click();
  await expect(preview.getByText("Vacant", { exact: true })).toBeVisible();
  await expect(preview.getByText("Matches", { exact: true })).toBeVisible();
  await expect(preview.getByText("123", { exact: true })).toBeVisible();
  await expect(open).toBeEnabled();
  await page.getByLabel("Token name").fill("Changed");
  await expect(preview).not.toContainText("Vacant");
  await expect(open).toHaveCount(0);
});
