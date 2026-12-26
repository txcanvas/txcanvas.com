import { expect, test, type Page } from "@playwright/test";

const recipient = "0x1111111111111111111111111111111111111111";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Network" });
const switchTo = async (page: Page, from: string, to: string) => {
  await page.getByRole("banner").getByRole("button", { name: from, exact: true }).click();
  await dialog(page).getByRole("button", { name: to, exact: true }).click();
};

test("prepares Zora legacy USDC deposits and withdrawals in whole base units", async ({ page }) => {
  await page.goto("/");
  await switchTo(page, "Sepolia", "Ethereum Mainnet");
  await button(page, "Bridge").click();
  await page.getByLabel("Destination network").selectOption("zora");
  await page.getByLabel("Bridge asset").selectOption("USDzC");
  const deposit = page.getByRole("region", { name: "Deposit route" });
  await expect(deposit).toContainText("Unverified on-chain");
  await expect(button(page, "Verify token pair")).toHaveCount(0);
  await page.getByLabel("L2 recipient").fill(recipient);
  await page.getByLabel("Deposit amount (USDC)").fill("1.000001");
  await button(page, "Preview deposit").click();
  const data = (await deposit.locator("pre").innerText()).toLowerCase();
  const usdc = "a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48".padStart(64, "0");
  const bridged = "cccccccc7021b32ebb4e8c08314bd62f7c653ec4".padStart(64, "0");
  expect(data.slice(10, 138)).toBe(usdc + bridged);
  expect(BigInt("0x" + data.slice(202, 266))).toEqual(1000001n);
  await expect(button(page, "Open exact approval in builder")).toBeVisible();
  await switchTo(page, "Mainnet", "Zora");
  await button(page, "Bridge").click();
  await page.getByLabel("Bridge asset").selectOption("USDzC");
  await page.getByLabel("L1 recipient").fill(recipient);
  await page.getByLabel("Withdrawal amount (USDzC)").fill("1.000001");
  await button(page, "Preview withdrawal").click();
  const back = await page.getByRole("region", { name: "Withdrawal route" }).locator("pre").innerText();
  expect(back.slice(10, 138).toLowerCase()).toBe(bridged + usdc);
  await expect(button(page, "Open exact approval in builder")).toHaveCount(0);
  await button(page, "Track on Ethereum Mainnet").click();
  await expect(page.getByLabel("Withdrawal network")).toHaveValue("7777777");
});

test("separates the Arbitrum gateway allowance, retryable ETH and withdrawal", async ({ page, baseURL }) => {
  const outside: string[] = [];
  await page.route("**/*", (route) => {
    if (
      route.request().method() === "GET" &&
      new URL(route.request().url()).origin === new URL(baseURL!).origin
    )
      return route.continue();
    outside.push(route.request().url());
    return route.abort();
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await switchTo(page, "Sepolia", "Ethereum Mainnet");
  await button(page, "Bridge").click();
  await page.getByLabel("Destination network").selectOption("arbitrum");
  await page.getByLabel("Bridge asset").selectOption("WBTC");
  const deposit = page.getByRole("region", { name: "Deposit route" });
  await expect(deposit).toContainText(/0x72Ce9c846789fdB6fC1f34aC4AD25Dd9ef7031ef/i);
  await page.getByLabel("L2 recipient").fill(recipient);
  await page.getByLabel("Deposit amount (WBTC)").fill("0.00000001");
  await button(page, "Preview deposit").click();
  await expect(button(page, "Open deposit in builder")).toHaveCount(0);
  async function price() {
    await page.getByLabel("L2 gas limit").fill("200000");
    await page.getByLabel("Max L2 fee per gas (Gwei)").fill("0.1");
    await page.getByLabel("Max submission cost (wei)").fill("1000000000000");
    await button(page, "Preview deposit").click();
  }
  await price();
  await expect(deposit).toContainText("0.000021 ETH");
  await expect(button(page, "Open deposit in builder")).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel("Deposit amount (WBTC)").fill("0.01");
  await expect(button(page, "Open deposit in builder")).toHaveCount(0);
  await expect(page.getByLabel("L2 gas limit")).toHaveValue("");
  await price();
  await button(page, "Open exact approval in builder").click();
  const allowance = await page.getByLabel("Calldata", { exact: true }).inputValue();
  expect(allowance).toBe(
    "0x095ea7b3" + "a3a7b6f88361f48403514059f1f16c8e78d60eec".padStart(64, "0") + "f4240".padStart(64, "0"),
  );
  await switchTo(page, "Mainnet", "Arbitrum One");
  await button(page, "Bridge").click();
  await page.getByLabel("Bridge asset").selectOption("WBTC");
  await page.getByLabel("Withdrawal amount (WBTC)").fill("0.01");
  await page.getByLabel("L1 recipient").fill(recipient);
  await button(page, "Preview withdrawal").click();
  await expect(button(page, "Open exact approval in builder")).toHaveCount(0);
  await button(page, "Open withdrawal in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x5288c571Fd7aD117beA99bF60FE0846C4E84F933/i,
  );
  expect(outside).toEqual([]);
});

test("requires explicit dual-network consent and blocks a mismatched pair", async ({ page, baseURL }) => {
  const requests: string[] = [];
  let bad = true;
  await page.route("**/*", (route) => {
    const req = route.request();
    if (req.method() === "GET" && new URL(req.url()).origin === new URL(baseURL!).origin)
      return route.continue();
    if (req.method() !== "POST") return route.abort();
    const l2 = new URL(req.url()).hostname === "rpc.zora.energy";
    const { method, id, params } = req.postDataJSON();
    const data = String(params?.[0]?.data ?? "");
    requests.push(method);
    const word = (x: string) => "0x" + x.padStart(64, "0");
    let result;
    if (method === "eth_chainId") result = l2 ? "0x" + (7777777).toString(16) : "0x1";
    else if (method === "eth_blockNumber") result = "0x100";
    else if (data === "0x313ce567") result = word(bad && l2 ? "8" : "6");
    else if (data.startsWith("0x01ffc9a7")) result = word(data.slice(10, 18) === "ffffffff" ? "0" : "1");
    else if (data === "0x5c975abb") result = word("0");
    else if (data === "0xc01e1bd6") result = word("a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48");
    else result = word("4200000000000000000000000000000000000010");
    return route.fulfill({ json: { id, jsonrpc: "2.0", result } });
  });
  await page.goto("/");
  await switchTo(page, "Sepolia", "Ethereum Mainnet");
  await page.getByRole("banner").getByRole("button", { name: "Mainnet", exact: true }).click();
  await dialog(page)
    .getByRole("checkbox", { name: /Enable online tools/ })
    .check();
  await button(page, "Go online on mainnet").click();
  await button(page, "Bridge").click();
  await page.getByLabel("Destination network").selectOption("zora");
  await page.getByLabel("Bridge asset").selectOption("USDzC");
  await expect(button(page, "Verify token pair")).toBeDisabled();
  await page.getByLabel(/Allow read-only checks/).check();
  expect(requests).toEqual([]);
  await button(page, "Verify token pair").click();
  await expect(page.getByText(/Token decimals differ/)).toBeVisible();
  await expect(button(page, "Preview deposit")).toBeDisabled();
  bad = false;
  await button(page, "Verify token pair").click();
  await expect(page.getByText(/Token mapping and decimals matched/)).toBeVisible();
  await expect(button(page, "Preview deposit")).toBeEnabled();
  await page.getByLabel("Destination network").selectOption("arbitrum");
  await page.getByLabel("Bridge asset").selectOption("WBTC");
  await expect(button(page, "Estimate retryable fees")).toBeDisabled();
  await expect(page.getByLabel(/Allow read-only checks/)).not.toBeChecked();
  expect(requests.every((x) => ["eth_chainId", "eth_blockNumber", "eth_call"].includes(x))).toBe(true);
});
