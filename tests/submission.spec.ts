import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// The fixed placeholder signature r = s = 1 is also used in the SDK tests. No signing keys.
const target = "0x1111111111111111111111111111111111111111";
const main = {
  id: "0x1",
  name: "Mainnet",
  raw: "0x02eb0107843b9aca008506fc23ac008252089411111111111111111111111111111111111111110180c0800101",
  signer: "0x2510f3D9987c30F07b7ec7522C7bFd98502ec32a",
  hash: "0x86f05961622dfb4232b54e36023d0d57286289a0c09fa402a8343603d5f1392e",
};
const testnet = {
  id: "0xaa36a7",
  name: "Sepolia",
  raw: "0x02ee83aa36a707843b9aca008506fc23ac008252089411111111111111111111111111111111111111110180c0800101",
  signer: "0x1388e22FDf43526E086e05703c912c7FAc8e2051",
  hash: "0x4e95dd4c74607a8ee08982ee854aea7dfacc222a135e917b092c896a429fd63e",
};
type Call = { method: string; params: unknown[] };
function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}
async function mock(page: Page, baseURL: string, chain: typeof main, decline = false) {
  const calls: Call[] = [];
  const results: Record<string, unknown> = {
    eth_chainId: chain.id,
    eth_sendRawTransaction: chain.hash,
    eth_getTransactionReceipt: { transactionHash: chain.hash, status: "0x1", blockNumber: "0x88" },
  };
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.method() === "GET" && new URL(req.url()).origin === new URL(baseURL).origin)
      return route.continue();
    if (req.method() !== "POST") return route.abort();
    const { method, id, params } = req.postDataJSON();
    calls.push({ method, params });
    if (!Object.hasOwn(results, method)) return route.abort();
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { id, jsonrpc: "2.0", result: await results[method] },
    });
  });
  await page.addInitScript(
    ({ chain, decline }) => {
      const wallet: Call[] = [];
      Object.assign(window, {
        wallet,
        ethereum: {
          on() {},
          removeListener() {},
          async request({ method, params }: Call) {
            wallet.push({ method, params });
            if (method === "eth_chainId") return chain.id;
            if (method === "eth_accounts" || method === "eth_requestAccounts") return [chain.signer];
            if (method === "wallet_requestPermissions")
              return [{ parentCapability: "eth_accounts", caveats: [{ value: [chain.signer] }] }];
            if (method === "eth_signTransaction") {
              if (decline) throw Object.assign(new Error("denied"), { code: 4001 });
              return chain.raw;
            }
            throw new Error("Unexpected wallet call");
          },
        },
      });
    },
    { chain, decline },
  );
  await page.goto("/");
  const wallet = () => page.evaluate(() => (window as typeof window & { wallet: Call[] }).wallet);
  return { calls, wallet, results };
}
async function selectMainnet(page: Page) {
  await button(page, "Sepolia").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Ethereum Mainnet/ })
    .click();
}
async function prepare(page: Page) {
  await button(page, "Connect wallet").click();
  await button(page, "Browser wallet").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByLabel("Recipient address").fill(target);
  await page.getByLabel("Amount").fill("0.000000000000000001");
  await button(page, "Review transaction").click();
  await button(page, "Prepare signing file").click();
  await page.getByLabel("Nonce").fill("7");
  await page.getByLabel("Gas limit").fill("21000");
  await page.getByLabel("Max fee (Gwei)").fill("30");
  await page.getByLabel("Priority fee (Gwei)").fill("1");
  await button(page, "Preview signing file").click();
}
test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([]);
});

for (const chain of [testnet, main])
  test(
    chain.name + " requires independent wallet signing and broadcast consent",
    async ({ page, baseURL }) => {
      const { calls, wallet } = await mock(page, baseURL!, chain);
      if (chain === main) {
        await selectMainnet(page);
        await button(page, "Mainnet").click();
        await page.getByRole("checkbox", { name: /Enable online/ }).check();
        await button(page, "Go online on mainnet").click();
        expect(await wallet()).toEqual([]);
      }
      await prepare(page);
      const sign = button(page, "Sign in wallet");
      await expect(sign).toBeDisabled();
      await page.getByRole("checkbox", { name: /Sign only/ }).check();
      expect((await wallet()).filter((c) => c.method === "eth_signTransaction")).toHaveLength(0);
      await sign.click();
      await expect(page.getByRole("dialog")).toContainText("Signature verified");
      const signatures = (await wallet()).filter((c) => c.method === "eth_signTransaction");
      expect(signatures).toHaveLength(1);
      expect(signatures[0].params[0]).toMatchObject({
        from: chain.signer,
        chainId: chain.id,
        to: target,
        value: "0x1",
        nonce: "0x7",
        type: "0x2",
      });
      expect((await wallet()).some((c) => c.method.startsWith("eth_send"))).toBe(false);
      const downloaded = page.waitForEvent("download");
      await button(page, "Save signed HEX").click();
      expect(await readFile(await (await downloaded).path(), "utf8")).toBe(chain.raw);
      await button(page, "Open broadcast review").click();
      await expect(page.getByLabel("Signed HEX")).toHaveValue(chain.raw);
      await button(page, "Review signed transaction").click();
      const report = page.getByRole("region", { name: "Broadcast review" });
      await expect(report).toContainText(chain.signer);
      await expect(report).toContainText(chain.hash);
      const send = button(page, "Broadcast on " + chain.name);
      await expect(send).toBeDisabled();
      await page.getByRole("checkbox", { name: /I verified/ }).check();
      expect(calls).toEqual([]);
      await send.click();
      await expect(report).toContainText("Submitted to " + chain.name);
      await expect(send).toHaveCount(0);
      expect(calls.map((c) => c.method)).toEqual(["eth_chainId", "eth_sendRawTransaction"]);
      expect(calls[1].params).toEqual([chain.raw]);
      await button(page, "Check receipt").click();
      await expect(report).toContainText("Succeeded in block 136");
      await button(page, "History").click();
      await expect(page.getByRole("dialog")).not.toContainText(chain.raw);
    },
  );

test("an ambiguous RPC reply locks the hash across reviews until a receipt check", async ({
  page,
  baseURL,
}) => {
  const { results, calls } = await mock(page, baseURL!, testnet);
  results.eth_sendRawTransaction = main.hash;
  results.eth_getTransactionReceipt = null;
  await button(page, "Broadcast").click();
  const input = page.getByLabel("Signed HEX");
  await input.fill(testnet.raw);
  await button(page, "Review signed transaction").click();
  await page.getByRole("checkbox", { name: /I verified/ }).check();
  const send = button(page, "Broadcast on Sepolia");
  await send.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("different hash");
  await expect(send).toHaveCount(0);
  await button(page, "Transfer").click();
  await button(page, "Broadcast").click();
  await input.fill(testnet.raw);
  await button(page, "Review signed transaction").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Submission was not confirmed");
  await expect(send).toHaveCount(0);
  await button(page, "Check receipt").click();
  await button(page, "Review a possible retry").click();
  await expect(send).toBeDisabled();
  expect(calls.map((call) => call.method)).toEqual([
    "eth_chainId",
    "eth_sendRawTransaction",
    "eth_chainId",
    "eth_getTransactionReceipt",
  ]);
});

test("rejecting the signature clears consent with no transaction sent", async ({ page, baseURL }) => {
  const { calls } = await mock(page, baseURL!, testnet, true);
  await prepare(page);
  await page.getByRole("checkbox", { name: /Sign only/ }).check();
  await button(page, "Sign in wallet").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Signature declined");
  await expect(button(page, "Sign in wallet")).toBeDisabled();
  expect(calls).toEqual([]);
});
test("signed file verification stays local on the wrong chain and offline", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const { calls, wallet } = await mock(page, baseURL!, main);
  await button(page, "Broadcast").click();
  await page
    .getByLabel("Signed file")
    .setInputFiles({ name: "signed.hex", mimeType: "text/plain", buffer: Buffer.from(main.raw) });
  await button(page, "Review signed transaction").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Network mismatch");
  await expect(button(page, "Check receipt")).toHaveCount(0);
  await selectMainnet(page);
  await expect(page.getByLabel("Signed HEX")).toHaveValue("");
  await page.getByLabel("Signed HEX").fill(main.raw);
  await button(page, "Review signed transaction").click();
  await expect(page.getByText(/Offline review only/)).toBeVisible();
  await expect(button(page, "Broadcast on Mainnet")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  expect(calls).toEqual([]);
  expect(await wallet()).toEqual([]);
});
test("changing input while checking RPC chain cancels submission before the raw bytes leave", async ({
  page,
  baseURL,
}) => {
  const { calls, results } = await mock(page, baseURL!, testnet);
  let release!: () => void;
  results.eth_chainId = new Promise((resolve) => {
    release = () => resolve(testnet.id);
  });
  await button(page, "Broadcast").click();
  await page.getByLabel("Signed HEX").fill(testnet.raw);
  await button(page, "Review signed transaction").click();
  await page.getByRole("checkbox", { name: /I verified/ }).check();
  await button(page, "Broadcast on Sepolia").click();
  await expect.poll(() => calls.length).toBe(1);
  await page.getByLabel("Signed HEX").fill("");
  await expect(page.getByText(testnet.signer)).toHaveCount(0);
  release();
  await page.getByLabel("Signed HEX").fill("0xab");
  await button(page, "Review signed transaction").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Invalid signed");
  expect(calls.map((c) => c.method)).toEqual(["eth_chainId"]);
});

test("accepted bridge submissions appear in history without persisting signed bytes", async ({
  page,
  baseURL,
}) => {
  const bridge = {
    ...testnet,
    raw:
      "0x02f8b483aa36a707843b9aca008506fc23ac0083030d409421530aadf4dcfb9c477171400e40d4ef615868be01b884e11013dd" +
      "1".repeat(40).padStart(64, "0") +
      "30d40".padStart(64, "0") +
      "60".padStart(64, "0") +
      "0".repeat(64) +
      "c0800101",
    hash: "0xfeb55bd5509e239f697408e7fbcd4f6a4cbae2cc6a6e1d7ae8d558fe182daa26",
  };
  const { calls } = await mock(page, baseURL!, bridge);
  await button(page, "Broadcast").click();
  await page.getByLabel("Signed HEX").fill(bridge.raw);
  await button(page, "Review signed transaction").click();
  await page.getByRole("checkbox", { name: /I verified/ }).check();
  await button(page, "Broadcast on Sepolia").click();
  await expect(page.getByText(/Saved in Bridge history/)).toBeVisible();
  await button(page, "Bridge").click();
  await button(page, "Bridge history").click();
  await expect(page.getByText(bridge.hash, { exact: true })).toBeVisible();
  await expect(button(page, "Switch to Metal L2 Testnet")).toBeVisible();
  await page.getByLabel("Remember on this device").check();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("txcanvas.bridge-history.v1")!))).toEqual([
    { hash: bridge.hash, kind: "standard", source: 11155111, destination: 1740, addedAt: expect.any(Number) },
  ]);
  expect(calls.map((c) => c.method)).toEqual(["eth_chainId", "eth_sendRawTransaction"]);
});
