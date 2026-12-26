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
const sourceMsg = payload.slice(2, 26) + num(0) + payload.slice(90, 290) + num(0, 8) + payload.slice(298);
const mintHash = "0x" + "cd".repeat(32);
const header = { number: "0x84", hash: "0x" + "af".repeat(32) };
const payee = word(recipient.slice(2)),
  stable = "0x0b2c639c533813f4aa9d7837caf62653d097ff85";
const proof = (source: boolean, raw = sourceMsg) => {
  const metadata = {
    transactionHash: source ? txHash : mintHash,
    blockNumber: header.number,
    blockHash: header.hash,
    transactionIndex: "0x0",
  };
  const logs = source
    ? [
        {
          address: "0x" + transmitter,
          topics: ["0x8c5261668696ce22758910d05bab8f186d6eb247ceac2af2e82c7dc17669b036"],
          data: "0x" + num(32) + num(376) + raw + num(0, 16),
        },
      ]
    : [
        {
          address: stable,
          topics: [
            "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
            "0x" + num(0),
            "0x" + payee,
          ],
          data: "0x" + num(12345678),
        },
        {
          address: "0x" + messenger,
          topics: [
            "0x50c55e915134d457debfa58eb6f4342956f8b0616d51a89a3659360178e1ab63",
            "0x" + payee,
            "0x" + word(stable.slice(2)),
          ],
          data: "0x" + num(12345678) + num(0),
        },
        {
          address: "0x" + transmitter,
          topics: [
            "0xff48c13eda96b1cceacc6b9edeedc9e9db9d6226afbc30146b720c19d3addb1c",
            "0x" + payee,
            "0x" + num(73),
            "0x" + num(2000),
          ],
          data: "0x" + num(6) + word(messenger) + num(96) + num(228) + payload.slice(298) + num(0, 56),
        },
      ];
  return {
    ...metadata,
    status: "0x1",
    from: "0x" + "22".repeat(20),
    to: "0x" + (source ? messenger : transmitter),
    logs: logs.map((l, i) => ({ ...metadata, ...l, removed: false, logIndex: "0x" + i })),
  };
};
async function online(page: Page, network: string) {
  await page.getByRole("banner").getByRole("button", { name: network, exact: true }).click();
  await dialog(page)
    .getByRole("checkbox", { name: /Enable online tools/ })
    .check();
  await button(page, "Go online on mainnet").click();
}

test("previews a Sepolia to Codex Testnet burn and a separate sandbox allowance", async ({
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
  await page.goto("/");
  await button(page, "Bridge").click();
  await button(page, "Direct USDC").click();
  const mint = page.getByLabel("Mint network");
  expect(
    await mint.locator("option").evaluateAll((options) => options.map((o) => o.getAttribute("value"))),
  ).toEqual(["11155420", "84532", "421614", "4801", "1301", "763373", "2910", "59141", "812242", "33431"]);
  await mint.selectOption("812242");
  await page.getByLabel("Destination recipient").fill(recipient);
  await page.getByLabel("Burn amount (USDC)").fill("12.345678");
  await button(page, "Preview USDC burn").click();
  await expect(button(page, "Open exact approval in builder")).toBeVisible();
  const data = await page.getByRole("region", { name: "Direct transfer" }).locator("pre").innerText();
  const token = "1c7d4b196cb0c7b01d743fbc6116a902379c7238";
  expect(data.slice(10).toLowerCase()).toBe(
    [num(12345678), num(12), word(recipient.slice(2)), word(token), num(0), num(0), num(2000)].join(""),
  );
  await button(page, "Open exact approval in builder").click();
  expect((await page.getByLabel("Destination address").inputValue()).toLowerCase()).toBe("0x" + token);
  expect((await page.getByLabel("Calldata", { exact: true }).inputValue()).toLowerCase()).toBe(
    "0x095ea7b3" + word("8fe6b999dc680ccfdd5bf7eb0974218be2542daa") + num(12345678),
  );
  expect(external).toEqual([]);
});

test("targets the Edge-specific Circle messenger during offline burn review", async ({ page, baseURL }) => {
  const external: string[] = [];
  await page.route("**/*", (route) => {
    const req = route.request();
    if (req.method() === "GET" && new URL(req.url()).origin === new URL(baseURL!).origin)
      return route.continue();
    external.push(req.url());
    return route.abort();
  });
  await page.goto("/");
  await switchTo(page, "Sepolia", "Edge");
  await button(page, "Bridge").click();
  await button(page, "Direct USDC").click();
  await page.getByLabel("Mint network").selectOption("8453");
  await page.getByLabel("Destination recipient").fill(recipient);
  await page.getByLabel("Burn amount (USDC)").fill("1.23");
  await button(page, "Preview USDC burn").click();
  await button(page, "Open burn in builder").click();
  expect((await page.getByLabel("Destination address").inputValue()).toLowerCase()).toBe(
    "0x98706a006bc632df31cadfcbd43f38887ce2ca5c",
  );
  await button(page, "Review transaction").click();
  await expect(page.getByRole("dialog")).toContainText("Edge → Base");
  expect(external).toEqual([]);
});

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
  await expect(page.getByLabel("Mint network").locator("option")).toHaveCount(10);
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
  let attempted = false;
  let simulated = "";
  let expired = false;
  const renewalPath = "/v2/reattest/0x" + num(73);
  const fastMessage =
    payload.slice(0, 282) +
    num(1000, 8) +
    num(1000, 8) +
    payload.slice(298, 562) +
    num(100) +
    num(5) +
    num(10);
  const earlyBurn =
    sourceMsg.slice(0, 280) + num(1000, 8) + sourceMsg.slice(288, 560) + num(100) + num(0) + num(0);
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (req.method() === "GET" && url.origin === new URL(baseURL!).origin) return route.continue();
    if (url.origin === "https://iris-api.circle.com") {
      outside.push(url.pathname);
      if (url.pathname === renewalPath && req.method() === "POST")
        return route.fulfill({ json: { nonce: "73" } });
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
                message: expired ? fastMessage : payload,
                attestation,
                eventNonce: "0x" + num(73),
              },
            ],
          },
        });
      }
    }
    if (url.origin === "https://mainnet.base.org" && req.method() === "POST") {
      const { id, method } = req.postDataJSON();
      outside.push("source " + method);
      const result =
        method === "eth_chainId"
          ? "0x2105"
          : method === "eth_getTransactionReceipt"
            ? proof(true, expired ? earlyBurn : sourceMsg)
            : { ...header, transactions: [txHash] };
      return route.fulfill({ json: { id, jsonrpc: "2.0", result } });
    }
    if (url.origin === "https://mainnet.optimism.io" && req.method() === "POST") {
      const { id, method, params } = req.postDataJSON();
      outside.push(method);
      if (method === "eth_call" && params[0].data.length > 74) simulated = params[0].data;
      const result =
        method === "eth_getTransactionByHash"
          ? { ...proof(false), hash: mintHash, value: "0x0", input: simulated }
          : method === "eth_getTransactionReceipt"
            ? attempted
              ? { ...proof(false), status: "0x0", logs: [] }
              : proof(false)
            : method === "eth_getBlockByNumber"
              ? { ...header, transactions: [mintHash] }
              : method === "eth_chainId"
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
    "source eth_chainId",
    "/v2/messages/6",
    "source eth_getTransactionReceipt",
    "source eth_getBlockByNumber",
    "eth_blockNumber",
    "eth_call",
    "eth_call",
  ]);
  claimed = true;
  await button(page, "Check USDC status").click();
  await expect(page.getByText(/Nonce already used/)).toBeVisible();
  await expect(button(page, "Open mint in builder")).toHaveCount(0);
  await page.getByLabel(/Mint transaction hash/).fill(mintHash);
  await button(page, "Check USDC status").click();
  await expect(page.getByText(/USDC payment verified/)).toBeVisible();
  await expect(page.getByRole("region", { name: "USDC receipt" })).toContainText("12.345678 USDC");
  await expect(button(page, "Open mint in builder")).toHaveCount(0);
  attempted = true;
  claimed = false;
  await button(page, "Check USDC status").click();
  await expect(button(page, "Open mint retry in builder")).toBeDisabled();
  await page.getByLabel(/I checked the burn/).check();
  await expect(button(page, "Open mint retry in builder")).toBeEnabled();
  await page.getByLabel(/Mint transaction hash/).clear();
  attempted = false;
  expired = true;
  await button(page, "Check USDC status").click();
  const renew = button(page, "Request new attestation");
  await expect(renew).toBeDisabled();
  await expect(button(page, "Open mint retry in builder")).toHaveCount(0);
  await page.getByLabel(/Request a fresh attestation from Circle for this nonce/).check();
  expect(outside).not.toContain(renewalPath);
  await renew.click();
  await expect(page.getByText(/Renewal requested/)).toBeVisible();
  await expect(renew).toBeDisabled();
  expect(outside.filter((x) => x === renewalPath)).toHaveLength(1);
  await page.getByLabel("Burn transaction hash").clear();
  await expect(page.getByText(/USDC payment verified/)).toHaveCount(0);
  await expect(page.getByText(/Nonce already used/)).toHaveCount(0);
});
