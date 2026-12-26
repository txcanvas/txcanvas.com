import { expect, test, type Page } from "@playwright/test";

const contract = "0x1111111111111111111111111111111111111111";
const owner = "0x2222222222222222222222222222222222222222";
const recipient = "0x3333333333333333333333333333333333333333";
const spender = "0x4444444444444444444444444444444444444444";
const word = (address: string) => address.slice(2).padStart(64, "0");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const action = (page: Page) => page.getByRole("combobox", { name: "Asset action" });

async function intercept(page: Page, baseURL: string, chain = "0xaa36a7") {
  const calls: string[] = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL).origin) {
      return route.continue();
    }
    const { id, method, params } = request.postDataJSON();
    calls.push(method);
    let result: string;
    if (method === "eth_chainId") result = chain;
    else if (method === "eth_call" && params[0].to === contract) {
      const pair = word(owner) + word(spender);
      if (params[0].data === "0xdd62ed3e" + pair) result = "0x" + "ff".repeat(32);
      else if (params[0].data === "0xe985e9c5" + pair) result = "0x" + "1".padStart(64, "0");
      else if (params[0].data === "0x081812fc" + "2a".padStart(64, "0")) result = "0x" + word(spender);
      else return route.abort();
    } else return route.abort();
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { id, jsonrpc: "2.0", result },
    });
  });
  await page.goto("/");
  return calls;
}

test("previews both NFT transfer formats and carries the full ERC-1155 call into Builder", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const calls = await intercept(page, baseURL!);
  await button(page, "Assets").click();
  await button(page, "Use example").click();
  await button(page, "Preview draft").click();
  const draft = page.getByRole("region", { name: "Asset draft" });
  await expect(draft).toContainText("safeTransferFrom(address,address,uint256)");
  await expect(draft).toContainText(owner);
  await expect(draft).toContainText(recipient);
  await action(page).selectOption("erc1155");
  await expect(button(page, "Open in builder")).toHaveCount(0);
  await button(page, "Use example").click();
  await page.getByLabel("Quantity").fill("0");
  await button(page, "Preview draft").click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Quantity");
  await page.getByLabel("Quantity").fill("3");
  await page.getByLabel("Receiver data").fill("0x01ff");
  await button(page, "Preview draft").click();
  const data = await draft.locator("pre").innerText();
  expect(data.startsWith("0xf242432a" + word(owner) + word(recipient))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await button(page, "Open in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(contract);
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(data);
  expect(calls).toEqual([]);
});

test("checks allowances explicitly, clears stale reads and builds approval changes locally", async ({
  page,
  baseURL,
}) => {
  const calls = await intercept(page, baseURL!);
  await button(page, "Assets").click();
  await button(page, "Approvals").click();
  await button(page, "Use example").click();
  await button(page, "Preview draft").click();
  const draft = page.getByRole("region", { name: "Asset draft" });
  await expect(draft.locator("pre")).toHaveText("0x095ea7b3" + word(spender) + "0".repeat(64));
  expect(calls).toEqual([]);
  await button(page, "Check allowance").click();
  await expect(page.getByText(/maximum allowance/i)).toBeVisible();
  await page.getByLabel("Owner for lookup").fill(recipient);
  await expect(page.getByText(/maximum allowance/i)).toHaveCount(0);
  await action(page).selectOption("approve");
  await page.getByLabel("Amount (base units)").fill(String((1n << 256n) - 1n));
  await button(page, "Preview draft").click();
  await expect(draft).toContainText("unlimited access");
  await action(page).selectOption("revokeOperator");
  await button(page, "Use example").click();
  await button(page, "Check operator").click();
  await expect(page.getByText("Approved for all", { exact: true })).toBeVisible();
  await button(page, "Preview draft").click();
  await expect(draft.locator("pre")).toHaveText("0xa22cb465" + word(spender) + "0".repeat(64));
  expect(calls).toEqual(["eth_chainId", "eth_call", "eth_chainId", "eth_call"]);
});

test("keeps approval and supply drafts local in offline mainnet mode", async ({ page, baseURL }) => {
  const calls = await intercept(page, baseURL!);
  await page
    .getByRole("banner")
    .getByRole("button", { name: /Sepolia/ })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Ethereum Mainnet/ })
    .click();
  await button(page, "Assets").click();
  await button(page, "Approvals").click();
  await expect(button(page, "Check allowance")).toHaveCount(0);
  await button(page, "Use example").click();
  await button(page, "Preview draft").click();
  const draft = page.getByRole("region", { name: "Asset draft" });
  await expect(draft).toContainText("approve(address,uint256)");
  await button(page, "Mint & burn").click();
  await button(page, "Use example").click();
  await button(page, "Preview draft").click();
  await expect(draft).toContainText("mint(address,uint256)");
  await expect(draft).toContainText(recipient);
  await action(page).selectOption("burn");
  await button(page, "Use example").click();
  await button(page, "Preview draft").click();
  await expect(draft).toContainText("burn(uint256)");
  await expect(draft).not.toContainText(recipient);
  expect(calls).toEqual([]);
});

test("requires mainnet opt-in before approval reads and resets assets on mode change", async ({
  page,
  baseURL,
}) => {
  const calls = await intercept(page, baseURL!, "0x1");
  const banner = page.getByRole("banner");
  const dialog = page.getByRole("dialog");
  await banner.getByRole("button", { name: /Sepolia/ }).click();
  await dialog.getByRole("button", { name: /Ethereum Mainnet/ }).click();
  await button(page, "Assets").click();
  await button(page, "Use example").click();
  await banner.getByRole("button", { name: /Mainnet/ }).click();
  await dialog.getByRole("checkbox").check();
  await button(page, "Go online on mainnet").click();
  await expect(page.getByLabel("Token contract")).toHaveValue("");
  await button(page, "Approvals").click();
  await button(page, "Use example").click();
  expect(calls).toEqual([]);
  await button(page, "Check allowance").click();
  await expect(page.getByText(/maximum allowance/i)).toBeVisible();
  expect(calls).toEqual(["eth_chainId", "eth_call"]);
  await banner.getByRole("button", { name: /Mainnet/ }).click();
  await button(page, "Return to offline mode").click();
  await expect(page.getByText(/maximum allowance/i)).toHaveCount(0);
  await expect(page.getByLabel("Token contract")).toHaveValue("");
});
test("checks a single ERC-721 approval and prepares a zero-address revocation", async ({ page, baseURL }) => {
  const calls = await intercept(page, baseURL!);
  await button(page, "Assets").click();
  await button(page, "Approvals").click();
  await action(page).selectOption("revokeToken");
  await button(page, "Use example").click();
  await button(page, "Check token approval").click();
  await expect(page.getByText("Approved address " + spender)).toBeVisible();
  await button(page, "Preview draft").click();
  await expect(page.getByRole("region", { name: "Asset draft" })).toContainText(
    "0x095ea7b3" + "0".repeat(64) + "2a".padStart(64, "0"),
  );
  await page.getByLabel("Token ID").fill("43");
  await expect(page.getByText("Approved address " + spender)).toHaveCount(0);
  expect(calls).toEqual(["eth_chainId", "eth_call"]);
});
