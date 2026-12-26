import { expect, test, type Page } from "@playwright/test";

const recipient = "0x1111111111111111111111111111111111111111";
const txHash = "0x" + "ab".repeat(32);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Network" });
const switchTo = async (page: Page, from: string, to: string) => {
  await page.getByRole("banner").getByRole("button", { name: from, exact: true }).click();
  await dialog(page).getByRole("button", { name: to, exact: true }).click();
};

test("pairs Unichain tokens, separates exact approval, and keeps a mainnet claim offline", async ({
  page,
  baseURL,
}) => {
  const outside: string[] = [];
  await page.route("**/*", (route) => {
    const req = route.request();
    if (req.method() === "GET" && new URL(req.url()).origin === new URL(baseURL!).origin)
      return route.continue();
    outside.push(req.url());
    return route.abort();
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await switchTo(page, "Sepolia", "Ethereum Mainnet");
  await button(page, "Bridge").click();
  await page.getByLabel("Destination network").selectOption("unichain");
  await page.getByLabel("Bridge asset").selectOption("WBTC");
  await page.getByLabel("Deposit amount (WBTC)").fill("0.00000001");
  await page.getByLabel("L2 recipient").fill(recipient);
  await button(page, "Preview deposit").click();
  const preview = page.getByRole("region", { name: "Deposit route" });
  await expect(preview).toContainText("bridgeERC20To");
  await expect(preview).toContainText("0.00000001 WBTC");
  await button(page, "Open exact approval in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x2260fac5e5542a773aa44fbcfedf7c193bc2c599/i,
  );
  const data = await page.getByLabel("Calldata", { exact: true }).inputValue();
  expect(data).toBe(
    "0x095ea7b3" + "81014f44b0a345033bb2b3b21c7a1a308b35feea".padStart(64, "0") + "1".padStart(64, "0"),
  );

  await switchTo(page, "Mainnet", "Unichain");
  await button(page, "Bridge").click();
  await page.getByLabel("Bridge asset").selectOption("WBTC");
  await page.getByLabel("Withdrawal amount (WBTC)").fill("0.01");
  await page.getByLabel("L1 recipient").fill(recipient);
  await button(page, "Preview withdrawal").click();
  await expect(button(page, "Open exact approval in builder")).toHaveCount(0);
  await expect(button(page, "Open withdrawal in builder")).toBeVisible();
  await button(page, "Track on Ethereum Mainnet").click();
  await expect(page.getByLabel("Withdrawal network")).toHaveValue("130");
  await expect(page.getByText("Tracking requires an online connection.")).toBeVisible();
  await expect(button(page, "Check status")).toHaveCount(0);
  await expect(button(page, "Connect wallet")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(outside).toEqual([]);
});

test("checks both networks before a withdrawal lookup and clears status on edits and source changes", async ({
  page,
  baseURL,
}) => {
  const calls: string[] = [];
  let source = "0x1";
  await page.route("**/*", async (route) => {
    const req = route.request();
    const origin = new URL(req.url()).origin;
    if (req.method() === "GET" && origin === new URL(baseURL!).origin) return route.continue();
    if (req.method() !== "POST") return route.abort();
    const { method, params, id } = req.postDataJSON();
    const l1 = origin === "https://ethereum-sepolia-rpc.publicnode.com";
    if (!l1 && origin !== "https://sepolia.unichain.org") return route.abort();
    calls.push([l1 ? "L1" : "L2", method, ...(params || [])].join(" "));
    return route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        id,
        jsonrpc: "2.0",
        result: method === "eth_chainId" ? (l1 ? "0xaa36a7" : source) : null,
      },
    });
  });
  await page.goto("/");
  await button(page, "Bridge").click();
  await button(page, "Track & claim").click();
  await page.getByLabel("Withdrawal network").selectOption("1301");
  const hash = page.getByLabel("L2 withdrawal transaction hash");
  await hash.fill(txHash);
  const check = button(page, "Check status");
  await expect(check).toBeDisabled();
  const consent = page.getByRole("checkbox", { name: /Allow read-only checks/ });
  await consent.check();
  expect(calls).toEqual([]);
  await check.click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Unexpected RPC network");
  expect(calls.sort()).toEqual(["L1 eth_chainId", "L2 eth_chainId"]);
  source = "0x515";
  await check.click();
  await expect(page.getByText("Awaiting L2 receipt")).toBeVisible();
  expect(calls.at(-1)).toBe("L2 eth_getTransactionReceipt " + txHash);
  await expect(button(page, "Open claim in builder")).toHaveCount(0);
  await hash.fill("0x1234");
  await expect(page.getByText("Awaiting L2 receipt")).toHaveCount(0);
  await check.click();
  await expect(page.locator("form").getByRole("alert")).toContainText("32-byte");
  await page.getByLabel("Withdrawal network").selectOption("999999999");
  await expect(consent).not.toBeChecked();
  await expect(hash).toHaveValue("");
  expect(calls).toHaveLength(5);
});
