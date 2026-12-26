import { expect, test, type Page } from "@playwright/test";

const account = "0x1111111111111111111111111111111111111111";
const balance = {
  type: "function",
  name: "balanceOf",
  inputs: [{ type: "address", name: "owner" }],
  outputs: [{ type: "uint256", name: "balance" }],
  stateMutability: "view",
};
const overload = {
  ...balance,
  inputs: [{ type: "uint256", name: "id" }],
  stateMutability: "nonpayable",
};
const json = JSON.stringify([overload, balance]);
const calldata = "0x70a08231" + account.slice(2).padStart(64, "0");

async function openTool(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Transaction tools" }).getByRole("button", { name }).click();
}

async function pasteAbi(page: Page, source: string) {
  await page.getByLabel("ABI JSON").fill(source);
  await page.getByRole("button", { name: "Load functions" }).click();
}

async function interceptRpc(page: Page) {
  const calls: string[] = [];
  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const { method, id, params } = route.request().postDataJSON();
    calls.push(method);
    let result: string;
    if (method === "eth_chainId") result = "0xaa36a7";
    else if (method === "eth_call" && params[0].data === calldata) {
      result = "0x" + "2a".padStart(64, "0");
    } else return route.abort();
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { id, result, jsonrpc: "2.0" },
    });
  });
  return calls;
}

test("chooses overloads and matches a selector locally across the encoder and decoder", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const calls = await interceptRpc(page);
  await page.goto("/");
  await openTool(page, "Encoder");
  await page.getByRole("button", { name: "Import ABI" }).click();
  await pasteAbi(page, "{");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("valid JSON");
  await pasteAbi(page, json);
  const select = page.getByRole("combobox", { name: "ABI function" });
  await expect(select.locator("option")).toHaveCount(2);
  await select.selectOption("balanceOf(address)");
  await expect(page.getByRole("dialog")).toContainText(
    "balanceOf(address owner) view returns (uint256 balance)",
  );
  expect(await page.getByRole("dialog").evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(
    true,
  );
  await page.getByRole("button", { name: "Use function" }).click();
  await page.getByLabel("Arguments (JSON array)").fill(JSON.stringify([account]));
  await page.getByRole("button", { name: "Encode calldata" }).click();
  await expect(page.locator("pre")).toHaveText(calldata);

  await openTool(page, "Decoder");
  await page.getByLabel("Calldata").fill(calldata);
  await page.getByRole("button", { name: "Import ABI" }).click();
  await pasteAbi(page, json);
  await expect(select).toHaveValue("balanceOf(address)");
  await page.getByRole("button", { name: "Use function" }).click();
  await page.getByRole("button", { name: "Decode calldata" }).click();
  expect(JSON.parse(await page.locator("pre").innerText())).toEqual({
    signature: "balanceOf(address)",
    args: [account],
  });
  expect(calls).toEqual([]);
});

test("imports an artifact for a Sepolia read and only sends the explicit request", async ({ page }) => {
  const calls = await interceptRpc(page);
  await page.goto("/");
  await openTool(page, "Contract");
  await page.getByLabel("Contract address").fill(account);
  await page.getByRole("button", { name: "Import ABI" }).click();
  await page.getByLabel("ABI file").setInputFiles({
    name: "artifact.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ abi: [overload, balance], bytecode: "0x1234" })),
  });
  const select = page.getByRole("combobox", { name: "Read-only function" });
  await expect(select.locator("option")).toHaveCount(1);
  await expect(select).toHaveValue("balanceOf(address)");
  await page.getByRole("button", { name: "Use function" }).click();
  await page.getByLabel("Arguments (JSON array)").fill(JSON.stringify([account]));
  expect(calls).toEqual([]);
  await page.getByRole("button", { name: "Read contract" }).click();
  await expect(page.locator("pre")).toHaveText('"42"');
  expect(calls).toEqual(["eth_chainId", "eth_call"]);
});

test("a delayed file read cannot replace a more recent paste", async ({ page }) => {
  const calls = await interceptRpc(page);
  await page.addInitScript(() => {
    const text = File.prototype.text;
    File.prototype.text = async function () {
      const source = await text.call(this);
      await new Promise<void>((resolve) => Object.assign(window, { completeFileRead: resolve }));
      return source;
    };
  });
  await page.goto("/");
  await openTool(page, "Encoder");
  await page.getByRole("button", { name: "Import ABI" }).click();
  await page.getByLabel("ABI file").setInputFiles({
    name: "old.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify([overload])),
  });
  await page.waitForFunction(() => "completeFileRead" in window);
  await pasteAbi(page, JSON.stringify([balance]));
  await expect(page.getByRole("combobox")).toHaveValue("balanceOf(address)");
  await page.evaluate(() => (window as typeof window & { completeFileRead(): void }).completeFileRead());
  await page.getByRole("button", { name: "Use function" }).click();
  await expect(page.getByLabel("Function signature")).toHaveValue(/balanceOf\(address owner\)/);
  expect(calls).toEqual([]);
});
