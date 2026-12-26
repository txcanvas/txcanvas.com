import { test, expect, type Page } from "@playwright/test";

const safe = "0x1111111111111111111111111111111111111111";
const owner = "0x2222222222222222222222222222222222222222";
const target = "0x3333333333333333333333333333333333333333";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("carries a reviewed one-wei transfer into an offline Safe proposal and invalidates edited approvals", async ({
  page,
  baseURL,
}) => {
  const unexpected: string[] = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL!).origin)
      return route.continue();
    unexpected.push(request.method());
    await route.abort();
  });
  await page.goto("/");
  await button(page, "Sepolia").click();
  await page.getByRole("button", { name: /Ethereum Mainnet/ }).click();
  await page.getByLabel("Recipient address").fill(target);
  await page.getByLabel("Amount").fill("0.000000000000000001");
  await button(page, "Review transaction").click();
  await button(page, "Build multisig proposal").click();
  await expect(page.getByLabel("Call target")).toHaveValue(target);
  await expect(page.getByLabel("Value (ETH)")).toHaveValue("0.000000000000000001");
  await expect(button(page, "Check Safe on chain")).toHaveCount(0);
  await page.getByLabel("Safe address").fill(safe);
  await page.getByLabel("Safe nonce").fill("12");
  await page.getByLabel("Threshold").fill("2");
  await page.getByLabel("Owner addresses").fill(owner);
  await button(page, "Review proposal").click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Threshold must");
  await page.getByLabel("Owner addresses").fill(owner + "\n" + target);
  await button(page, "Review proposal").click();
  const review = page.getByRole("region", { name: "Safe proposal" });
  const payload = JSON.parse(await review.locator("pre").innerText());
  expect(payload.domain).toEqual({ chainId: 1, verifyingContract: safe });
  expect(payload.message).toMatchObject({ to: target, value: "1", nonce: "12", operation: 0 });
  await page.getByLabel("Owner signatures").fill("0x12");
  await button(page, "Verify approvals").click();
  await expect(review.getByRole("alert")).toContainText("65-byte");
  await expect(button(page, "Open execution in Builder")).toHaveCount(0);
  await page.getByLabel("Safe nonce").fill("13");
  await expect(page.getByLabel("Owner signatures")).toHaveCount(0);
  expect(unexpected).toEqual([]);
});

test("gas scenarios use recent fees only on request and leave the fee inputs unchanged", async ({ page }) => {
  const methods: string[] = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const { id, method, params } = request.postDataJSON();
    methods.push(method);
    if (method === "eth_feeHistory") expect(params).toEqual(["0x5", "latest", [10, 50, 90]]);
    const result =
      method === "eth_chainId"
        ? "0xaa36a7"
        : {
            oldestBlock: "0x1",
            baseFeePerGas: ["0x0", "0x3b9aca00"],
            reward: [["0x0", "0x3b9aca00", "0x77359400"]],
          };
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { jsonrpc: "2.0", id, result },
    });
  });
  await page.goto("/");
  await page.getByLabel("Recipient address").fill(target);
  await page.getByLabel("Amount").fill("1");
  await button(page, "Review transaction").click();
  await button(page, "Prepare signing file").click();
  for (const [label, value] of [
    ["Nonce", "1"],
    ["Gas limit", "21000"],
    ["Max fee (Gwei)", "3"],
    ["Priority fee (Gwei)", "2"],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByText("Analyze gas fees").click();
  expect(methods).toEqual([]);
  await button(page, "Load recent fees").click();
  await expect(page.getByText("Total fee at limit").locator("..")).toContainText("0.000063 ETH");
  await page.getByLabel("Scenario base fee (Gwei)").fill("4");
  await expect(page.getByText(/max fee is below/)).toBeVisible();
  await expect(page.getByLabel("Max fee (Gwei)", { exact: true })).toHaveValue("3");
  expect(methods).toEqual(["eth_chainId", "eth_feeHistory"]);
});
