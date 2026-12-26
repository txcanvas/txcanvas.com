import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const target = "0x1111111111111111111111111111111111111111";
const controller = "0x2222222222222222222222222222222222222222";
const task = {
  version: 1,
  chainId: 1,
  condition: "utc",
  threshold: "2020-01-01T00:00:00Z",
  to: target,
  valueEth: "0.04",
  data: "0xabcd",
};

async function open(page: Page, baseURL: string, offline = false) {
  const calls: string[] = [];
  const replies: Record<string, string> = {
    eth_chainId: "0xaa36a7",
    eth_blockNumber: "0x2a",
    eth_gasPrice: "0x3b9aca00",
  };
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL).origin)
      return route.continue();
    if (request.method() !== "POST") return route.abort();
    const { id, method, params } = request.postDataJSON();
    calls.push(method);
    if (!Object.hasOwn(replies, method) || params?.length) return route.abort();
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { id, jsonrpc: "2.0", result: replies[method] },
    });
  });
  await page.goto("/");
  if (offline) {
    await page
      .getByRole("banner")
      .getByRole("button", { name: /Sepolia/ })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Ethereum Mainnet/ })
      .click();
  }
  await button(page, "Automation").click();
  return { calls, replies };
}

test("imports and exports a local UTC reminder and requires explicit review on offline mainnet", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const { calls } = await open(page, baseURL!, true);
  const file = page.locator('input[type="file"][aria-label="Task file"]');
  const upload = (chainId: number) =>
    file.setInputFiles({
      name: "task.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...task, chainId })),
    });
  await upload(11155111);
  await expect(page.locator("form").getByRole("alert")).toContainText("chain ID");
  await upload(1);
  await expect(page.getByText(/Task loaded/)).toBeVisible();
  await expect(button(page, "Start watching")).toHaveCount(0);
  await button(page, "Review task").click();
  await expect(page.getByText(/Condition met/)).toHaveCount(0);
  const pending = page.waitForEvent("download");
  await button(page, "Export JSON").click();
  const download = await pending;
  expect(JSON.parse(await readFile(await download.path(), "utf8"))).toEqual(task);
  await button(page, "Start watching").click();
  await expect(page.getByText(/Condition met/)).toBeVisible();
  await expect(button(page, "Open in builder")).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await page.getByRole("checkbox", { name: /reviewed the chain/ }).check();
  await button(page, "Open in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(target);
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(task.data);
  expect(calls).toEqual([]);
});

test("only polls after Start and drops observations on stop, edits or an incorrect RPC chain", async ({
  page,
  baseURL,
}) => {
  const { calls, replies } = await open(page, baseURL!);
  await page.getByLabel("Watch condition").selectOption("block");
  await page.getByLabel("Target block").fill("43");
  await page.getByLabel("Target address").fill(target);
  await button(page, "Review task").click();
  expect(calls).toEqual([]);
  await button(page, "Start watching").click();
  await expect(page.getByText(/Block 42/)).toBeVisible();
  await button(page, "Stop watching").click();
  await expect(page.getByText(/Block 42/)).toHaveCount(0);
  expect(calls.slice().sort()).toEqual(["eth_blockNumber", "eth_chainId", "eth_gasPrice"]);
  await page.getByLabel("Watch condition").selectOption("gas");
  await page.getByLabel("Maximum gas price").fill("1");
  await button(page, "Review task").click();
  await button(page, "Start watching").click();
  await expect(page.getByText(/Condition met/)).toBeVisible();
  await page.getByLabel("Maximum gas price").fill("2");
  await expect(button(page, "Open in builder")).toHaveCount(0);
  replies.eth_chainId = "0x1";
  await button(page, "Review task").click();
  await button(page, "Start watching").click();
  await expect(page.getByRole("region", { name: "Task review" }).getByRole("alert")).toContainText(
    "did not report Sepolia",
  );
  await expect(button(page, "Open in builder")).toHaveCount(0);
  expect(calls).toHaveLength(7);
});

test("blocks remote watches offline and builds matching TimelockController calls locally", async ({
  page,
  baseURL,
}) => {
  const { calls } = await open(page, baseURL!, true);
  await page.getByLabel("Watch condition").selectOption("block");
  await page.getByLabel("Target block").fill("42");
  await page.getByLabel("Target address").fill(target);
  await button(page, "Review task").click();
  await expect(button(page, "Start watching")).toBeDisabled();
  await page.getByLabel("Task type").selectOption("schedule");
  await page.getByLabel("Timelock controller").fill(controller);
  await page.getByLabel("Target address").fill(target);
  await page.getByLabel("Value (ETH)").fill("0.5");
  await page.getByLabel("Delay (seconds)").fill("86400");
  await button(page, "Use zero salt").click();
  await button(page, "Review task").click();
  const review = page.getByRole("region", { name: "Task review" });
  const operation = review.getByText("Operation ID", { exact: true }).locator("..").locator("code");
  const id = await operation.innerText();
  await expect(review.locator("pre").last()).toHaveText(/^0x01d5062a/);
  await page.getByLabel("Task type").selectOption("execute");
  await button(page, "Review task").click();
  await expect(operation).toHaveText(id);
  const data = await review.locator("pre").last().innerText();
  expect(data.startsWith("0x134008d3")).toBe(true);
  await page.getByRole("checkbox", { name: /reviewed the chain/ }).check();
  await button(page, "Open in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(controller);
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(data);
  expect(calls).toEqual([]);
});
