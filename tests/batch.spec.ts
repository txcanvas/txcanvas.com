import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const first = "0x1111111111111111111111111111111111111111";
const second = "0x2222222222222222222222222222222222222222";
const destination = "0x3333333333333333333333333333333333333333";
const token = "0x4444444444444444444444444444444444444444";

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function download(page: Page, name: string) {
  const pending = page.waitForEvent("download");
  await button(page, name).click();
  const result = await pending;
  return readFile(await result.path(), "utf8");
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === new URL(baseURL!).origin && request.method() === "GET")
      return route.continue();
    throw new Error("Batch preparation must stay offline.");
  });
  await page.goto("/");
  await button(page, "Batch").click();
});

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([]);
});

test("corrects a bad row and exports ordered Sepolia transfers and Safe calls", async ({ page }) => {
  await button(page, "Use example").click();
  const rows = page.getByLabel("Recipients (CSV)");
  await rows.fill(first + ",1\n" + first + ",2");
  await button(page, "Review batch").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Line 2");
  await expect(button(page, "All JSON")).toHaveCount(0);
  await rows.fill("recipient,amount\n" + first + ",0.25\n" + second + ",0.5");
  await button(page, "Review batch").click();
  const preview = page.getByRole("region", { name: "Batch preview" });
  await expect(preview).toContainText("0.75 ETH");
  await expect(preview).toContainText("0.00126 ETH");
  await expect(button(page, "Review transaction 2")).toContainText("Nonce 8");
  const json = JSON.parse(await download(page, "All JSON"));
  expect(json).toMatchObject([
    { chainId: "0xaa36a7", nonce: "0x7", to: first, value: "0x3782dace9d90000" },
    { chainId: "0xaa36a7", nonce: "0x8", to: second, value: "0x6f05b59d3b20000" },
  ]);
  const hex = (await download(page, "All HEX")).split("\n");
  expect(hex).toHaveLength(2);
  await button(page, "Review transaction 2").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(second);
  expect(JSON.parse(await download(page, "Download JSON"))).toEqual(json[1]);
  await dialog.getByRole("button", { name: "HEX", exact: true }).click();
  await expect(dialog.locator("pre")).toHaveText(hex[1]);
  expect(await download(page, "Download HEX")).toBe(hex[1]);
  await page.keyboard.press("Escape");
  await preview.getByText("Safe multisig").click();
  const safe = JSON.parse(await download(page, "Download Safe JSON"));
  expect(safe.chainId).toBe("11155111");
  expect(safe.transactions).toMatchObject([
    { to: first, value: "250000000000000000" },
    { to: second, value: "500000000000000000" },
  ]);
  await page.getByLabel("Starting nonce").fill("18");
  await expect(button(page, "All HEX")).toHaveCount(0);
  await expect(button(page, "Download Safe JSON")).toHaveCount(0);
  await button(page, "Review batch").click();
  await expect(button(page, "Review transaction 2")).toContainText("Nonce 19");
});

test("collects ERC-20 on mobile mainnet without exporting source addresses", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page
    .getByRole("banner")
    .getByRole("button", { name: /Sepolia/ })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Ethereum Mainnet/ })
    .click();
  await button(page, "ERC-20").click();
  await button(page, "Collect").click();
  await page.getByLabel("Token contract").fill(token);
  await page.getByLabel("Token decimals").fill("6");
  await page.getByLabel("Destination address").fill(destination);
  await page.getByLabel("Sources (CSV)").fill(first + ",1.25,9\n" + second + ",0.75,0");
  await page.getByLabel("Gas limit").fill("80000");
  await page.getByLabel("Max fee (Gwei)").fill("30");
  await page.getByLabel("Priority fee (Gwei)").fill("1.5");
  await button(page, "Review batch").click();
  const preview = page.getByRole("region", { name: "Batch preview" });
  await expect(preview).toContainText("2 tokens");
  await expect(preview).toContainText("0.0048 ETH");
  await expect(preview).toContainText(first);
  await expect(preview).toContainText(second);
  await expect(preview.getByText("Safe multisig")).toHaveCount(0);
  const text = await download(page, "All JSON");
  expect(text).not.toContain(first);
  expect(text).not.toContain(second);
  expect(text).not.toContain('"from"');
  const prefix = "0xa9059cbb" + destination.slice(2).padStart(64, "0");
  expect(JSON.parse(text)).toMatchObject([
    { chainId: "0x1", nonce: "0x9", to: token, value: "0x0", data: prefix + "1312d0".padStart(64, "0") },
    { chainId: "0x1", nonce: "0x0", to: token, value: "0x0", data: prefix + "b71b0".padStart(64, "0") },
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await button(page, "Review transaction 1").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(first);
  await expect(dialog).toContainText(destination);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await page.getByLabel("Token contract").fill(first);
  await expect(page.getByLabel("Token decimals")).toHaveValue("");
  await expect(button(page, "All JSON")).toHaveCount(0);
  await button(page, "Reset").click();
  await expect(page.getByLabel("Recipients (CSV)")).toHaveValue("");
});
