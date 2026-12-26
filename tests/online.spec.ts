import { expect, test, type Page } from "@playwright/test";

const sender = "0x1111111111111111111111111111111111111111";
const recipient = "0x2222222222222222222222222222222222222222";

async function openMainnet(page: Page, baseURL: string) {
  const results: Record<string, unknown> = {
    eth_chainId: "0x1",
    eth_blockNumber: "0xbc614e",
    eth_gasPrice: "0x59682f00",
    eth_getTransactionCount: "0xc",
    eth_estimateGas: "0x5208",
    eth_maxPriorityFeePerGas: "0x3b9aca00",
    eth_getBlockByNumber: { baseFeePerGas: "0x77359400" },
  };
  const origin = new URL(baseURL).origin;
  const requests: { method: string; params: unknown[] }[] = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === origin) return route.continue();
    if (request.method() !== "POST") return route.abort();
    const { id, method, params } = request.postDataJSON();
    requests.push({ method, params });
    if (!Object.hasOwn(results, method)) return route.abort();
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { id, jsonrpc: "2.0", result: await results[method] },
    });
  });
  const banner = page.getByRole("banner");
  const dialog = page.getByRole("dialog", { name: "Network" });
  const mainnet = banner.getByRole("button", { name: "Mainnet" });
  const sepolia = banner.getByRole("button", { name: "Sepolia" });
  const enable = dialog.getByRole("button", { name: "Go online on mainnet" });
  const consent = dialog.getByRole("checkbox", { name: /Enable online tools/ });
  const disconnect = dialog.getByRole("button", { name: "Return to offline mode" });

  async function selectMainnet() {
    await sepolia.click();
    await dialog.getByRole("button", { name: /Ethereum Mainnet/ }).click();
    await expect(mainnet).toBeVisible();
    await expect(banner.getByRole("button", { name: "Connect wallet" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Simulate" })).toBeHidden();
  }

  async function goOnline() {
    await mainnet.click();
    await expect(consent).not.toBeChecked();
    await expect(enable).toBeDisabled();
    await consent.check();
    await enable.click();
    await expect(banner.getByRole("button", { name: "Connect wallet" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Simulate" })).toBeVisible();
  }

  await page.goto("/");
  await selectMainnet();
  return { requests, results, selectMainnet, goOnline, mainnet, sepolia, consent, dialog, disconnect };
}

async function openFeeForm(page: Page, includeSender = true) {
  await page.getByLabel("Recipient address").fill(recipient);
  await page.getByLabel("Amount").fill("1");
  if (includeSender) {
    await page.getByRole("button", { name: "Simulation settings" }).click();
    await page.getByLabel("Sender address").fill(sender);
  }
  await page.getByRole("button", { name: "Review transaction" }).click();
  await page.getByRole("button", { name: "Prepare signing file" }).click();
  await expect(page.getByLabel("Nonce")).toBeVisible();
  return page.getByRole("button", { name: "Suggest fees" });
}

test("mainnet consent is temporary and network reads require a separate click", async ({ page, baseURL }) => {
  const { requests, mainnet, dialog, consent, goOnline, disconnect, selectMainnet, sepolia } =
    await openMainnet(page, baseURL!);
  await mainnet.click();
  await expect(dialog.getByRole("button", { name: "Check network" })).toBeHidden();
  await consent.check();
  await page.keyboard.press("Escape");
  await goOnline();
  await mainnet.click();
  expect(requests).toEqual([]);
  await dialog.getByRole("button", { name: "Check network" }).click();
  await expect(dialog.getByText("12,345,678")).toBeVisible();
  await expect(dialog.getByText("1.5 Gwei")).toBeVisible();
  expect(requests[0].method).toBe("eth_chainId");
  expect(
    requests
      .slice(1)
      .map(({ method }) => method)
      .sort(),
  ).toEqual(["eth_blockNumber", "eth_gasPrice"]);
  await disconnect.click();
  await expect(page.getByRole("button", { name: "Simulate" })).toBeHidden();
  await goOnline();
  await mainnet.click();
  await dialog.getByRole("button", { name: /Ethereum Sepolia/ }).click();
  await selectMainnet();
  await goOnline();
  await page.reload();
  await expect(sepolia).toBeVisible();
  await selectMainnet();
  expect(requests).toHaveLength(3);
});

test("fee suggestions populate all four values and preserve a manual change", async ({ page, baseURL }) => {
  const { requests, goOnline } = await openMainnet(page, baseURL!);
  await goOnline();
  const suggest = await openFeeForm(page);
  expect(requests).toEqual([]);
  await suggest.click();
  await expect(page.getByLabel("Nonce")).toHaveValue("12");
  await expect(page.getByLabel("Gas limit")).toHaveValue("21000");
  await expect(page.getByLabel("Max fee (Gwei)")).toHaveValue("5");
  await expect(page.getByLabel("Priority fee (Gwei)")).toHaveValue("1");
  expect(requests[0].method).toBe("eth_chainId");
  expect(requests.find((item) => item.method === "eth_getTransactionCount")?.params).toEqual([
    sender,
    "pending",
  ]);
  expect(requests.find((item) => item.method === "eth_estimateGas")?.params).toEqual([
    { from: sender, to: recipient, data: "0x", value: "0xde0b6b3a7640000" },
  ]);
  await page.getByLabel("Max fee (Gwei)").fill("6");
  await page.getByRole("button", { name: "Preview signing file" }).click();
  const preview = page.getByRole("dialog").locator("pre").filter({ hasText: "maxFeePerGas" });
  expect(JSON.parse(await preview.innerText())).toMatchObject({
    chainId: "0x1",
    nonce: "0xc",
    gas: "0x5208",
    maxFeePerGas: "0x165a0bc00",
  });
  await page.getByRole("button", { name: "Edit fees" }).click();
  await expect(page.getByLabel("Max fee (Gwei)")).toHaveValue("6");
  expect(requests).toHaveLength(5);
});

test("no sender means no suggestions and a wrong chain blocks sending the draft", async ({
  page,
  baseURL,
}) => {
  const { goOnline, requests, results } = await openMainnet(page, baseURL!);
  await goOnline();
  await expect(await openFeeForm(page, false)).toBeHidden();
  await page.keyboard.press("Escape");
  expect(requests).toEqual([]);
  results.eth_chainId = "0xaa36a7";
  const suggest = await openFeeForm(page);
  await suggest.click();
  await expect(page.getByText(/did not report Mainnet/)).toBeVisible();
  await expect(page.getByLabel("Nonce")).toHaveValue("");
  expect(requests.map(({ method }) => method)).toEqual(["eth_chainId"]);
});

test("leaving online mode cancels a pending chain check before further reads", async ({ page, baseURL }) => {
  const { goOnline, mainnet, dialog, requests, results, disconnect } = await openMainnet(page, baseURL!);
  let release!: () => void;
  results.eth_chainId = new Promise<string>((resolve) => {
    release = () => resolve("0x1");
  });
  await goOnline();
  await mainnet.click();
  await dialog.getByRole("button", { name: "Check network" }).click();
  await expect.poll(() => requests.length).toBe(1);
  await disconnect.click();
  release();
  await mainnet.click();
  await expect(dialog.getByRole("button", { name: "Go online on mainnet" })).toBeDisabled();
  await page.waitForLoadState("networkidle");
  expect(requests.map(({ method }) => method)).toEqual(["eth_chainId"]);
});
