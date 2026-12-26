import { test, expect, type Page } from "@playwright/test";

const recipient = "0x" + "11".repeat(20);
const refund = "0x" + "22".repeat(20);
const opPool = "0xe8cdf27acd73a434d661c84887215f7598e7d0d3";
const opMessaging = "0xf1fcb4cbd57b67d683972a59b6a7b1e2e8bf27e6";
const baseMessaging = "0x5634c4a5fed09819e3c46d86a965dd9447d86e47";
const amount = 10n ** 16n;
const fee = 10n ** 12n;
const hash = "0x" + "cd".repeat(32);
const destinationHash = "0x" + "ef".repeat(32);
const word = (n: bigint | number | string) => BigInt(n).toString(16).padStart(64, "0");
const hex = (...args: (bigint | number | string)[]) => "0x" + args.map(word).join("");
const btn = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function open(page: Page, online = false) {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await btn(page, "Sepolia").click();
  await btn(page, "OP Mainnet").click();
  if (online) {
    await btn(page, "OP Mainnet").click();
    await page.getByLabel(/Enable online tools/).check();
    await btn(page, "Go online on mainnet").click();
  }
  await btn(page, "Bridge").click();
  await btn(page, "Direct ETH").click();
  await expect(page.getByLabel("ETH destination").locator("option")).toHaveCount(5);
  await page.getByLabel("ETH destination").selectOption("8453");
  await page.getByLabel("Destination recipient").fill(recipient);
  await page.getByLabel("Source fee refund address").fill(refund);
  await page.getByLabel("Send amount (ETH)").fill("0.01");
}

test("direct ETH uses a native pool, separate messaging fee and zero approval offline", async ({
  page,
  baseURL,
}) => {
  const outside: string[] = [];
  await page.route("**/*", (route) => {
    const req = route.request();
    if (req.method() === "GET" && new URL(req.url()).origin === new URL(baseURL!).origin)
      return route.continue();
    outside.push(req.url());
    return route.abort();
  });
  await open(page);
  await expect(btn(page, "Get Stargate quote")).toHaveCount(0);
  const preview = btn(page, "Preview ETH transfer");
  await page.getByLabel("Send amount (ETH)").fill("0.0100001");
  await page.getByLabel("Messaging fee (wei)").fill(String(fee));
  await preview.click();
  await expect(page.locator("form").getByRole("alert")).toContainText("multiple of 0.000001 ETH");
  await page.getByLabel("Send amount (ETH)").fill("0.01");
  await expect(page.getByLabel("Messaging fee (wei)")).toHaveValue("");
  await page.getByLabel("Minimum received (ETH)").fill("0.00999");
  await page.getByLabel("Messaging fee (wei)").fill(String(fee));
  await preview.click();
  const review = page.getByRole("region", { name: "ETH transfer" });
  await expect(review).toContainText("0.010001 ETH");
  await expect(btn(page, "Open exact approval in builder")).toHaveCount(0);
  const data = await review.locator("pre").innerText();
  expect(data.slice(10)).toBe(
    [128, fee, 0, refund, 30184, recipient, amount, 9990000000000000n, 224, 256, 288, 0, 0, 0]
      .map(word)
      .join(""),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await btn(page, "Open transfer in builder").click();
  expect((await page.getByLabel("Destination address").inputValue()).toLowerCase()).toBe(opPool);
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0.010001");
  await btn(page, "Review transaction").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("sendToken");
  await expect(dialog).toContainText("OP Mainnet → Base");
  await expect(dialog).toContainText("0.00999 ETH");
  await expect(dialog).toContainText("Refund on source");
  await expect(dialog).toContainText(refund);
  expect(outside).toEqual([]);
});

test("quotes native ETH and checks only one consented LayerZero message on the selected path", async ({
  page,
  baseURL,
}) => {
  const calls: string[] = [];
  const answers = [
    "0xa",
    "0x123",
    hex(0),
    hex(30111),
    hex(1),
    hex(6),
    hex(2_000_000),
    hex(1, 2, 3, opMessaging, 5, 0),
    hex(13),
    hex(baseMessaging),
    hex(10n ** 12n, 2n * 10n ** 18n, 160, amount, amount, 0),
    hex(fee, 0),
  ];
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (req.method() === "GET" && url.origin === new URL(baseURL!).origin) return route.continue();
    if (url.origin === "https://mainnet.optimism.io" && req.method() === "POST") {
      const { id, method } = req.postDataJSON();
      calls.push(method);
      return route.fulfill({ json: { id, jsonrpc: "2.0", result: answers.shift() } });
    }
    if (req.method() === "GET" && req.url() === "https://scan.layerzero-api.com/v1/messages/tx/" + hash) {
      calls.push("scan");
      return route.fulfill({
        json: {
          data: [
            {
              guid: "0x" + "ab".repeat(32),
              pathway: {
                srcEid: 30111,
                dstEid: 30184,
                sender: { address: opMessaging },
                receiver: { address: baseMessaging },
              },
              source: { tx: { txHash: hash, payload: "0x01000d" + word(recipient) + "0000000000002710" } },
              destination: { tx: { txHash: destinationHash } },
              status: { name: "DELIVERED" },
            },
          ],
        },
      });
    }
    calls.push("unexpected");
    return route.abort();
  });
  await open(page, true);
  await expect(btn(page, "Get Stargate quote")).toBeDisabled();
  await page.getByLabel(/Allow a read-only Stargate quote/).check();
  expect(calls).toEqual([]);
  await btn(page, "Get Stargate quote").click();
  await expect(page.getByLabel("Messaging fee (wei)")).toHaveValue(String(fee));
  expect(calls).toEqual(["eth_chainId", "eth_blockNumber", ...Array(10).fill("eth_call")]);
  await btn(page, "Preview ETH transfer").click();
  await expect(btn(page, "Open transfer in builder")).toBeVisible();
  await page.getByLabel("Destination recipient").fill(refund);
  await expect(btn(page, "Open transfer in builder")).toHaveCount(0);
  await expect(page.getByLabel("Messaging fee (wei)")).toHaveValue("");
  await page.getByText("Track delivery", { exact: true }).click();
  await page.getByLabel("Source transaction hash").fill(hash);
  await expect(btn(page, "Check message status")).toBeDisabled();
  await page.getByLabel(/Share this transaction hash/).check();
  expect(calls).toHaveLength(12);
  await btn(page, "Check message status").click();
  await expect(page.getByText("Message delivered", { exact: true })).toBeVisible();
  await expect(page.getByText(destinationHash, { exact: true })).toBeVisible();
  expect(calls.slice(12)).toEqual(["scan"]);
  await page.getByLabel("ETH destination").selectOption("1868");
  await expect(page.getByText(destinationHash, { exact: true })).toHaveCount(0);
  await expect(page.getByLabel(/Allow a read-only Stargate quote/)).not.toBeChecked();
  await expect(page.getByLabel("Send amount (ETH)")).toHaveValue("");
});
