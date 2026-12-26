import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const recipient = "0x1111111111111111111111111111111111111111";
const target = "0x2222222222222222222222222222222222222222";

const draft = {
  type: "0x2",
  chainId: "0x1",
  nonce: "0x7",
  gas: "0x13880",
  maxFeePerGas: "0x6fc23ac00",
  maxPriorityFeePerGas: "0x59682f00",
  to: target,
  value: "0x0",
  data: "0x095ea7b3" + recipient.slice(2).padStart(64, "0") + "ff".repeat(32),
  accessList: [],
};

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === new URL(baseURL!).origin && request.method() === "GET")
      return route.continue();
    throw new Error("File inspection must be offline");
  });
  await page.goto("/");
});

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([]);
});

test("reopens the actual two downloaded formats and compares their unsigned bytes", async ({ page }) => {
  await page.getByLabel("Recipient address").fill(recipient);
  await page.getByLabel("Amount").fill("0.000000000000000001");
  await button(page, "Review transaction").click();
  await button(page, "Prepare signing file").click();
  await page.getByLabel("Nonce").fill("7");
  await page.getByLabel("Gas limit").fill("21000");
  await page.getByLabel("Max fee (Gwei)").fill("30");
  await page.getByLabel("Priority fee (Gwei)").fill("1");
  await button(page, "Preview signing file").click();
  const files = [];
  for (const format of ["JSON", "HEX"]) {
    const pending = page.waitForEvent("download");
    await button(page, "Download " + format).click();
    const download = await pending;
    files.push({
      name: download.suggestedFilename(),
      mimeType: "text/plain",
      buffer: await readFile(await download.path()),
    });
  }
  await page.keyboard.press("Escape");
  await button(page, "Inspect").click();
  await page.getByLabel("Choose File A").setInputFiles(files[0]);
  await button(page, "Compare a second file").click();
  await page.getByLabel("Choose File B").setInputFiles(files[1]);
  await button(page, "Compare files").click();
  const review = page.getByRole("region", { name: "File review" });
  await expect(review).toContainText("Both files encode the same unsigned transaction.");
  await expect(review).toContainText("0.000000000000000001 ETH");
  await expect(review).toContainText("0.00063 ETH");
  await expect(review.getByRole("alert")).toHaveCount(0);
  await button(page, "File B · HEX").click();
  await review.locator("summary").filter({ hasText: "Canonical HEX" }).click();
  await expect(review.getByLabel("Canonical HEX")).toHaveValue(files[1].buffer.toString());
  await button(page, "Remove file B").click();
  await expect(review).not.toContainText("same unsigned transaction");
});

test("flags the file network and approval, identifies differences, and drops stale results", async ({
  page,
}) => {
  await button(page, "Inspect").click();
  await page.getByLabel("File A contents").fill(JSON.stringify(draft));
  await button(page, "Inspect file").click();
  const review = page.getByRole("region", { name: "File review" });
  await expect(review.getByRole("alert")).toContainText("Network mismatch");
  await expect(review).toContainText("Maximum uint256 approval");
  await expect(review).toContainText(recipient);
  await expect(button(page, "Sepolia")).toBeVisible();
  await button(page, "Compare a second file").click();
  await page
    .getByLabel("File B contents")
    .fill(JSON.stringify({ ...draft, chainId: "0xaa36a7", nonce: "0x8", data: "0x" }));
  await button(page, "Compare files").click();
  await expect(review).toContainText("Transactions differ");
  await expect(review).toContainText("Chain ID, Calldata, Nonce");
  await review.getByText("Show changed values").click();
  await expect(review).toContainText("First difference at byte 1");
  await expect(review).toContainText("End of data");
  await button(page, "File B · JSON").click();
  await expect(review.getByRole("alert")).toHaveCount(0);
  await expect(review).not.toContainText("Maximum uint256 approval");
  await page.getByLabel("File B contents").fill(JSON.stringify({ ...draft, r: "0x1" }));
  await expect(review).not.toContainText("Transactions differ");
  await button(page, "Compare files").click();
  await expect(page.locator("form").getByRole("alert")).toContainText("File B");
  await button(page, "History").click();
  await expect(page.getByRole("dialog")).toContainText("No activity yet");
});

test("zero can revoke an ERC-20 allowance or approve NFT number zero", async ({ page }) => {
  await button(page, "Inspect").click();
  await page
    .getByLabel("File A contents")
    .fill(JSON.stringify({ ...draft, data: draft.data.slice(0, -64) + "0".repeat(64) }));
  await button(page, "Inspect file").click();
  await expect(page.getByRole("region", { name: "File review" })).toContainText(
    "On ERC-721 a nonzero spender can receive control of token ID 0.",
  );
});

test("identifies token recipient and fee edits even when both calldata lengths match", async ({ page }) => {
  await button(page, "Inspect").click();
  await button(page, "Compare a second file").click();
  const original = {
    ...draft,
    chainId: "0xaa36a7",
    data: "0xa9059cbb" + recipient.slice(2).padStart(64, "0") + "1".padStart(64, "0"),
  };
  const edited = {
    ...original,
    data: original.data.replace(recipient.slice(2), target.slice(2)),
    maxFeePerGas: "0x737be7600",
  };
  await page.getByLabel("File A contents").fill(JSON.stringify(original));
  await page.getByLabel("File B contents").fill(JSON.stringify(edited));
  await button(page, "Compare files").click();
  const review = page.getByRole("region", { name: "File review" });
  await expect(review).toContainText("Calldata, Max fee per gas");
  await review.getByText("Show changed values").click();
  await expect(review).toContainText("First difference at byte 17");
  await expect(review).toContainText("31 Gwei");
  await expect(review).toContainText(recipient);
  await button(page, "File B · JSON").click();
  await expect(review).not.toContainText(recipient);
});

test("invalid or oversized files fail locally and an example fits a mobile screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await button(page, "Inspect").click();
  await page
    .getByLabel("Choose File A")
    .setInputFiles({ name: "too-large.hex", mimeType: "text/plain", buffer: Buffer.alloc(4194305) });
  await expect(page.locator("form").getByRole("alert")).toContainText("4 MiB");
  await page.getByLabel("File A contents").fill("unexpected private text");
  await button(page, "Inspect file").click();
  await expect(page.locator("form").getByRole("alert")).toContainText("File A");
  await expect(page.locator("form").getByRole("alert")).not.toContainText("unexpected private text");
  await button(page, "Use example").click();
  await button(page, "Compare files").click();
  await expect(page.getByText("transfer(address,uint256)")).toBeVisible();
  await expect(page.getByText("1250000")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await button(page, "Reset").click();
  await expect(page.getByLabel("File A contents")).toHaveValue("");
  await expect(page.getByLabel("File B contents")).toHaveCount(0);
});
