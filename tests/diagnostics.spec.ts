import { expect, test, type Page } from "@playwright/test";

const sender = "0x1111111111111111111111111111111111111111";
const recipient = "0x2222222222222222222222222222222222222222";

function balance(eth: bigint) {
  return {
    status: "0x1",
    returnData: "0x" + (eth * 10n ** 18n).toString(16).padStart(64, "0"),
    gasUsed: "0x6600",
  };
}
const result = [{
  calls: [
    balance(10n), balance(2n),
    { status: "0x1", returnData: "0x", gasUsed: "0x5208" },
    balance(9n), balance(3n),
  ],
}];

async function openDiagnostics(page: Page, respond: () => Promise<object>) {
  const methods: string[] = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const { id, method } = request.postDataJSON();
    methods.push(method);
    if (method !== "eth_chainId" && method !== "eth_simulateV1") return route.abort();
    const payload = method === "eth_chainId" ? { result: "0xaa36a7" } : await respond();
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { id, jsonrpc: "2.0", ...payload },
    });
  });
  await page.goto("/");
  await page.getByLabel("Recipient address").fill(recipient);
  await page.getByLabel("Amount").fill("1");
  await page.getByRole("button", { name: "Simulation settings" }).click();
  await page.getByLabel("Sender address").fill(sender);
  await page.getByRole("button", { name: "Asset changes" }).click();
  expect(methods).toEqual([]);
  await page.getByRole("button", { name: "Run diagnostics" }).click();
  return methods;
}

test("reports measured differences only after explicit advanced simulation", async ({ page }) => {
  const methods = await openDiagnostics(page, async () => ({ result }));
  await expect(page.getByText("21,000 gas used")).toBeVisible();
  await expect(page.getByText("-1", { exact: true })).toBeVisible();
  await expect(page.getByText("+1", { exact: true })).toBeVisible();
  await page.locator("summary").filter({ hasText: "0x222222" }).click();
  await expect(page.getByText("Before 2", { exact: true })).toBeVisible();
  await expect(page.getByText("After 3", { exact: true })).toBeVisible();
  await page.getByLabel("Amount").fill("2");
  await expect(page.getByText("21,000 gas used")).toBeHidden();
  expect(methods).toEqual(["eth_chainId", "eth_simulateV1"]);
});

test("explains an unsupported RPC without falling back to another simulation", async ({ page }) => {
  const methods = await openDiagnostics(page, async () => ({
    error: { code: -32601, message: "Unsupported method" },
  }));
  await expect(page.getByText(/does not support eth_simulateV1/)).toBeVisible();
  await expect(page.getByText("Execution completed")).toBeHidden();
  expect(methods).toEqual(["eth_chainId", "eth_simulateV1"]);
});

test("an old network response cannot populate an edited draft", async ({ page }) => {
  let reply!: () => void;
  const pending = new Promise<void>((resolve) => { reply = resolve; });
  const methods = await openDiagnostics(page, async () => {
    await pending;
    return { result };
  });
  await expect.poll(() => methods).toEqual(["eth_chainId", "eth_simulateV1"]);
  await page.getByLabel("Sender address").fill(recipient);
  reply();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("21,000 gas used")).toBeHidden();
  await expect(page.getByRole("button", { name: "Run diagnostics" })).toBeEnabled();
});
