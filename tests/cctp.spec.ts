import { expect, test, type Page } from "@playwright/test";

const recipient = "0x1111111111111111111111111111111111111111";
const txHash = "0x" + "ab".repeat(32);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Network" });
const switchTo = async (page: Page, from: string, to: string) => {
  await page.getByRole("banner").getByRole("button", { name: from, exact: true }).click();
  await dialog(page).getByRole("button", { name: to, exact: true }).click();
};

const baseToken = "833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const messenger = "28b5a0e9c621a5badaa536219b3a228c8168cf5d";
const transmitter = "81d40f21f12a8f0e3252bccb954d722d4c464b64";
const word = (s: string) => s.padStart(64, "0");
const num = (n: number, len = 64) => n.toString(16).padStart(len, "0");
const attestation = "0x" + "11".repeat(64) + "1b";
const payload =
  "0x" +
  [
    num(1, 8),
    num(6, 8),
    num(2, 8),
    num(73),
    word(messenger),
    word(messenger),
    num(0),
    num(2000, 8),
    num(2000, 8),
    num(1, 8),
    word(baseToken),
    word(recipient.slice(2)),
    num(12_345_678),
    word("22".repeat(20)),
    num(0),
    num(0),
    num(0),
  ].join("");
async function online(page: Page, network: string) {
  await page.getByRole("banner").getByRole("button", { name: network, exact: true }).click();
  await dialog(page)
    .getByRole("checkbox", { name: /Enable online tools/ })
    .check();
  await button(page, "Go online on mainnet").click();
}

test("builds a direct Base to OP burn and destination mint offline without leaking addresses", async ({
  page,
  baseURL,
}) => {
  const external: string[] = [];
  await page.route("**/*", (route) => {
    const req = route.request();
    if (req.method() === "GET" && new URL(req.url()).origin === new URL(baseURL!).origin)
      return route.continue();
    external.push(req.url());
    return route.abort();
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await switchTo(page, "Sepolia", "Base");
  await button(page, "Bridge").click();
  await button(page, "Direct USDC").click();
  await expect(page.getByLabel("Mint network").locator("option")).toHaveCount(7);
  await page.getByLabel("Mint network").selectOption("10");
  await page.getByLabel("Destination recipient").fill(recipient);
  await page.getByLabel("Burn amount (USDC)").fill("12.345678");
  await expect(button(page, "Get Circle fee")).toHaveCount(0);
  await button(page, "Preview USDC burn").click();
  await expect(button(page, "Open exact approval in builder")).toBeVisible();
  const data = await page.getByRole("region", { name: "Direct transfer" }).locator("pre").innerText();
  expect(data.slice(10)).toBe(
    [num(12345678), num(2), word(recipient.slice(2)), word(baseToken), num(0), num(0), num(2000)].join(""),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button(page, "Open burn in builder").click();
  expect((await page.getByLabel("Destination address").inputValue()).toLowerCase()).toBe("0x" + messenger);
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(data);
  await button(page, "Review transaction").click();
  await expect(page.getByRole("dialog")).toContainText("depositForBurn");
  await expect(page.getByRole("dialog")).toContainText("Base → OP Mainnet");
  await page.keyboard.press("Escape");
  await button(page, "Bridge").click();
  await button(page, "Receive on OP Mainnet").click();
  await expect(page.getByLabel("Burn network")).toHaveValue("8453");
  await page.getByLabel("CCTP message").fill(payload);
  await page.getByLabel("Circle attestation").fill(attestation);
  await button(page, "Preview USDC mint").click();
  await expect(button(page, "Open mint in builder")).toBeDisabled();
  await expect(page.getByRole("region", { name: "USDC receipt" })).toContainText("12.345678 USDC");
  await page.getByLabel(/I checked the burn/).check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button(page, "Open mint in builder").click();
  expect((await page.getByLabel("Destination address").inputValue()).toLowerCase()).toBe("0x" + transmitter);
  await button(page, "Review transaction").click();
  await expect(page.getByRole("dialog")).toContainText("receiveMessage");
  await expect(page.getByRole("dialog")).toContainText("12.345678 USDC");
  expect(external).toEqual([]);
});

test("requires opt-in for Iris and destination simulation and never carries consent across chains", async ({
  page,
  baseURL,
}) => {
  const outside: string[] = [];
  let claimed = false;
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (req.method() === "GET" && url.origin === new URL(baseURL!).origin) return route.continue();
    if (url.origin === "https://iris-api.circle.com") {
      outside.push(url.pathname);
      if (url.pathname === "/v2/burn/USDC/fees/6/2")
        return route.fulfill({
          json: [
            { finalityThreshold: 1000, minimumFee: 1.5 },
            { finalityThreshold: 2000, minimumFee: 0 },
          ],
        });
      if (url.pathname === "/v2/messages/6" && url.searchParams.get("transactionHash") === txHash) {
        return route.fulfill({
          json: {
            sourceTxHash: txHash,
            messages: [
              {
                cctpVersion: 2,
                status: "complete",
                message: payload,
                attestation,
                eventNonce: "0x" + num(73),
              },
            ],
          },
        });
      }
    }
    if (url.origin === "https://mainnet.optimism.io" && req.method() === "POST") {
      const { id, method, params } = req.postDataJSON();
      outside.push(method);
      const result =
        method === "eth_chainId"
          ? "0xa"
          : method === "eth_blockNumber"
            ? "0x120"
            : "0x" + num(claimed || params[0].data.length > 74 ? 1 : 0);
      return route.fulfill({ json: { id, jsonrpc: "2.0", result } });
    }
    outside.push("unexpected");
    return route.abort();
  });
  await page.goto("/");
  await switchTo(page, "Sepolia", "Base");
  await online(page, "Base");
  await button(page, "Bridge").click();
  await button(page, "Direct USDC").click();
  await page.getByLabel("Mint network").selectOption("10");
  await page.getByLabel("Destination recipient").fill(recipient);
  await page.getByLabel("Transfer speed").selectOption("fast");
  await page.getByLabel("Burn amount (USDC)").fill("1.1");
  await expect(button(page, "Get Circle fee")).toBeDisabled();
  await page.getByLabel(/Allow a read-only fee/).check();
  expect(outside).toEqual([]);
  await button(page, "Get Circle fee").click();
  await expect(page.getByLabel("Maximum fee (USDC)")).toHaveValue("0.000165");
  await button(page, "Preview USDC burn").click();
  await expect(page.getByRole("region", { name: "Direct transfer" })).toContainText("1.099835 USDC");
  await page.getByLabel("Burn amount (USDC)").fill("2");
  await expect(button(page, "Open burn in builder")).toHaveCount(0);
  await expect(page.getByLabel("Maximum fee (USDC)")).toHaveValue("");
  await button(page, "Receive on OP Mainnet").click();
  await expect(button(page, "Check USDC status")).toHaveCount(0);
  await online(page, "OP Mainnet");
  await expect(page.getByLabel("Burn network")).toHaveValue("8453");
  await page.getByLabel("Burn transaction hash").fill(txHash);
  await expect(button(page, "Check USDC status")).toBeDisabled();
  await page.getByLabel(/Allow a lookup with Circle/).check();
  expect(outside).toEqual(["/v2/burn/USDC/fees/6/2"]);
  await button(page, "Check USDC status").click();
  await expect(page.getByText(/Ready to receive/)).toBeVisible();
  await expect(button(page, "Open mint in builder")).toBeDisabled();
  expect(outside.slice(1)).toEqual([
    "eth_chainId",
    "/v2/messages/6",
    "eth_blockNumber",
    "eth_call",
    "eth_call",
  ]);
  claimed = true;
  await button(page, "Check USDC status").click();
  await expect(page.getByText(/Already received/)).toBeVisible();
  await expect(button(page, "Open mint in builder")).toHaveCount(0);
  await page.getByLabel("Burn transaction hash").clear();
  await expect(page.getByText(/Already received/)).toHaveCount(0);
});
