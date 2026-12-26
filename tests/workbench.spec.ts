import { expect, test, type Page } from "@playwright/test";

const target = "0x1111111111111111111111111111111111111111";
const token = "0x2222222222222222222222222222222222222222";
const quantity = (n: number) => "0x" + n.toString(16).padStart(64, "0");

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([]);
});

async function load(page: Page, reply?: (method: string, params: unknown[]) => unknown) {
  const calls: string[] = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const { method, params, id } = request.postDataJSON();
    calls.push(method);
    const result = method === "eth_chainId" ? "0xaa36a7" : await reply?.(method, params);
    if (result === undefined) return route.abort();
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { id, result, jsonrpc: "2.0" },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Transaction workbench" })).toBeVisible();
  return calls;
}

test("rejects invalid precision and copies an exact unsigned one-wei transfer offline", async ({
  page,
  context,
}) => {
  const calls = await load(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByLabel("Recipient address").fill(target);
  await page.getByLabel("Amount").fill("0.0000000000000000001");
  await page.getByText("Review transaction").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("18 decimal places");
  await page.getByLabel("Amount").fill("0.000000000000000001");
  await page.getByText("Review transaction").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(target, { exact: true })).toBeVisible();
  await dialog.getByText("Copy JSON").click();
  await expect(dialog.getByText("Copied")).toBeVisible();
  const output = await page.evaluate(() => navigator.clipboard.readText());
  expect(JSON.parse(output)).toEqual({ chainId: "0xaa36a7", to: target, value: "0x1", data: "0x" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "History" }).click();
  await page.getByText("ETH transfer").click();
  await expect(dialog.locator("pre")).toHaveText(output);
  await page.getByText("Clear history").click();
  await expect(dialog).toContainText("No activity yet");
  expect(calls).toEqual([]);
});

test("builds an ERC-20 transfer locally and invalidates decimals on contract edits", async ({ page }) => {
  const calls = await load(page);
  await page.getByRole("button", { name: "ERC-20" }).click();
  await page.getByLabel("Token contract").fill(token);
  await page.getByLabel("Token decimals").fill("6");
  await page.getByLabel("Recipient address").fill(target);
  await page.getByLabel("Amount").fill("1.25");
  await page.getByText("Review transaction").click();
  const output = await page.getByRole("dialog").locator("pre").innerText();
  expect(JSON.parse(output)).toEqual({
    chainId: "0xaa36a7",
    to: token,
    value: "0x0",
    data: "0xa9059cbb" + target.slice(2).padStart(64, "0") + quantity(1250000).slice(2),
  });
  await page.keyboard.press("Escape");
  await page.getByLabel("Token contract").fill(target);
  await expect(page.getByLabel("Token decimals")).toHaveValue("");
  expect(calls).toEqual([]);
});

test("encodes a call, passes bytes to the builder, and decodes the same input", async ({ page }) => {
  const calls = await load(page);
  await page.getByText("Encoder", { exact: true }).click();
  await page.getByText("Use example").click();
  await page.getByText("Encode calldata").click();
  const encoded = await page.locator("pre").innerText();
  await page.getByText("Open in builder").click();
  await expect(page.getByLabel("Calldata")).toHaveValue(encoded);
  await page.getByLabel("Destination address").fill(token);
  await page.getByRole("button", { name: "JSON" }).click();
  await expect(page.locator("pre")).toContainText(encoded);
  await page.getByText("Decoder", { exact: true }).click();
  await page.getByLabel("Calldata").fill(encoded);
  await page.getByText("Decode calldata").click();
  expect(JSON.parse(await page.locator("pre").innerText())).toEqual({
    signature: "transfer(address,uint256)",
    args: [target, "1250000"],
  });
  expect(calls).toEqual([]);
});

test("reads a contract with an explicit return type", async ({ page }) => {
  const calls = await load(page, (method) => (method === "eth_call" ? quantity(1234) : undefined));
  await page.getByText("Contract", { exact: true }).click();
  await page.getByText("Use example").click();
  await page.getByRole("button", { name: "Read contract" }).click();
  await expect(page.locator("pre")).toHaveText('"1234"');
  expect(calls).toEqual(["eth_chainId", "eth_call"]);
});

test("simulates the preview and removes the estimate when the draft changes", async ({ page }) => {
  const values: Record<string, unknown> = {
    eth_gasPrice: "0x3b9aca00",
    eth_estimateGas: "0x5208",
    eth_call: "0x",
  };
  const paramsByMethod: Record<string, unknown[]> = {};
  const calls = await load(page, (method, params) => {
    paramsByMethod[method] = params;
    return values[method];
  });
  await page.getByLabel("Recipient address").fill(target);
  await page.getByLabel("Amount").fill("1");
  await page.getByText("Simulation settings").click();
  await page.getByLabel("Sender address").fill(token);
  await page.getByRole("button", { name: "Simulate" }).click();
  await expect(page.getByText("0.000021 ETH")).toBeVisible();
  expect(calls.sort()).toEqual(["eth_call", "eth_chainId", "eth_estimateGas", "eth_gasPrice"]);
  for (const method of ["eth_call", "eth_estimateGas"]) {
    expect(paramsByMethod[method][0]).toMatchObject({ to: target, from: token, value: "0xde0b6b3a7640000" });
  }
  await page.getByLabel("Amount").fill("2");
  await expect(page.getByText("0.000021 ETH")).toBeHidden();
});

test("phone layout fits every tool, including long calldata", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await load(page);
  for (const name of [
    "Transfer",
    "Batch",
    "Assets",
    "Builder",
    "Contract",
    "Encoder",
    "Decoder",
    "Inspect",
    "Swap",
    "Bridge",
    "Issue token",
    "Governance",
    "Automation",
    "Multisig",
    "Messages",
    "Broadcast",
  ]) {
    await page.getByRole("navigation", { name: "Transaction tools" }).getByRole("button", { name }).click();
    if (name === "Builder") {
      await page.getByLabel("Calldata").fill("0x" + "abcdef".repeat(120));
      await page.getByLabel("Destination address").fill(target);
      await page.getByRole("button", { name: "JSON" }).click();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  }
});

test("a late simulation cannot overwrite a newer draft", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls = await load(page, async (method) => {
    if (method === "eth_call") {
      await pending;
      return "0x";
    }
    return method === "eth_gasPrice" ? "0x3b9aca00" : "0x5208";
  });
  await page.getByLabel("Recipient address").fill(target);
  await page.getByLabel("Amount").fill("1");
  await page.getByRole("button", { name: "Simulate" }).click();
  await expect.poll(() => calls.length).toBe(4);
  await page.getByLabel("Amount").fill("2");
  release();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("2 ETH", { exact: true })).toBeVisible();
  await expect(page.getByText(/Call completed/)).toHaveCount(0);
  await expect(page.getByText("0.000021 ETH")).toHaveCount(0);
});

test("reads token precision on request and flags a false transfer result", async ({ page }) => {
  const calls = await load(page, (method, params) => {
    if (method === "eth_gasPrice") return "0x3b9aca00";
    if (method === "eth_estimateGas") return "0xa410";
    const { data } = params[0] as { data: string };
    if (data === "0x95d89b41") return quantity(32) + quantity(4).slice(2) + "554e4954".padEnd(64, "0");
    if (data === "0x313ce567") return quantity(6);
    if (data.startsWith("0xa9059cbb")) return quantity(0);
  });
  await page.getByRole("button", { name: "ERC-20" }).click();
  await page.getByLabel("Token contract").fill(token);
  expect(calls).toEqual([]);
  await page.getByText("Look up", { exact: true }).click();
  await expect(page.getByLabel("Token decimals")).toHaveValue("6");
  await page.getByLabel("Recipient address").fill(target);
  await page.getByLabel("Amount").fill("1.25");
  await expect(page.getByText("1.25 UNIT")).toBeVisible();
  await page.getByRole("button", { name: "Simulate" }).click();
  await expect(page.getByText("The token returned false.")).toBeVisible();
  expect(calls).toHaveLength(7);
});
