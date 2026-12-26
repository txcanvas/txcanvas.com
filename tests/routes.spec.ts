import { expect, test, type Page } from "@playwright/test";

const recipient = "0x1111111111111111111111111111111111111111";
const owner = "0x2222222222222222222222222222222222222222";
const uni = "0x7a250d5630b4cf539739df2c5dacb4c659f2488d";
const sushi = "0xd9e1ce17f2641f24ae83637ab66a2cca9c378b9f";
const usdc = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48";
const baseRouter = "0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24";
const baseSushi = "0x6bded42c6da8fbf0d2ba55b2fa120c5e0c8d7891";
const baseUsdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const cbBTC = "0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf";
const opWeth = "0x4200000000000000000000000000000000000006";
const word = (n: bigint) => n.toString(16).padStart(64, "0");
const address = (a: string) => a.slice(2).padStart(64, "0");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function setup(page: Page, baseURL: string) {
  const requests: { method: string; to?: string; data?: string }[] = [];
  const responses = { chainId: "0x1", wait: Promise.resolve() };
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.assign(window, {
      walletCalls: calls,
      ethereum: {
        on() {},
        removeListener() {},
        request: async ({ method }: { method: string }) => {
          calls.push(method);
          throw new Error("Unexpected wallet request.");
        },
      },
    });
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL).origin) {
      return route.continue();
    }
    if (request.method() !== "POST") return route.abort();
    const { method, id, params } = request.postDataJSON();
    const to = params?.[0]?.to?.toLowerCase();
    const data = params?.[0]?.data;
    requests.push({ method, to, data });
    let result: string;
    if (method === "eth_chainId") result = responses.chainId;
    else if (method === "eth_call" && (to === uni || to === sushi) && data.startsWith("0xd06ca61f")) {
      await responses.wait;
      const input = BigInt("0x" + data.slice(10, 74));
      const output = input === 10000000n ? 5_000_000_000_000_000n : 200000000n;
      result = "0x" + word(32n) + word(2n) + word(input) + word(to === uni ? output : output + output / 20n);
    } else if (
      method === "eth_call" &&
      to === "0x10158d43e6cc414dee1bd1eb0efc6a5cbcff244c" &&
      data.startsWith("0xc6a5026a")
    ) {
      const fee = BigInt("0x" + data.slice(202, 266));
      result = "0x" + word(fee === 500n ? 2000000n : 1000000n) + word(1n << 96n) + word(1n) + word(80000n);
    } else if (
      method === "eth_call" &&
      (to === baseRouter || to === baseSushi) &&
      data.startsWith("0xd06ca61f")
    ) {
      const via = data.slice(138, 202) === word(3n);
      const expected = address(baseUsdc) + (via ? address(opWeth) : "") + address(cbBTC);
      if (data.slice(202) !== expected) return route.abort();
      result =
        "0x" +
        word(32n) +
        word(via ? 3n : 2n) +
        word(10000000n) +
        (via
          ? word(30000000n) + word(to === baseRouter ? 1200n : 1100n)
          : word(to === baseRouter ? 1000n : 900n));
    } else if (
      method === "eth_call" &&
      to === usdc &&
      data === "0xdd62ed3e" + address(owner) + address(sushi)
    ) {
      result = "0x" + word(0n);
    } else return route.abort();
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { id, jsonrpc: "2.0", result },
    });
  });
  await page.goto("/");
  return { requests, responses };
}

async function mainnet(page: Page, online = false) {
  const banner = page.getByRole("banner");
  const dialog = page.getByRole("dialog", { name: "Network" });
  await banner.getByRole("button", { name: "Sepolia" }).click();
  await dialog.getByRole("button", { name: /Ethereum Mainnet/ }).click();
  if (online) {
    await banner.getByRole("button", { name: "Mainnet" }).click();
    await dialog.getByRole("checkbox", { name: /Enable online tools/ }).check();
    await dialog.getByRole("button", { name: "Go online on mainnet" }).click();
  }
}

test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => Reflect.get(window, "walletCalls"))).toEqual([]);
});

test("offline swap uses a manual quote with an expiry and transfers the exact draft to Builder", async ({
  page,
  baseURL,
}) => {
  await page.clock.install();
  const { requests } = await setup(page, baseURL!);
  await button(page, "Swap").click();
  await expect(page.getByText(/Sepolia pools are unsupported/)).toBeVisible();
  await mainnet(page);
  await button(page, "Swap").click();
  await expect(button(page, "Compare quotes")).toBeHidden();
  await page.getByLabel("Pay ETH").fill("0.125");
  await page.getByLabel("Recipient of USDC").fill(recipient);
  await page.getByLabel("External quote (USDC)").fill("200");
  await button(page, "Preview swap").click();
  await expect(page.getByText("199 USDC", { exact: true })).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(page.getByText(/Quote expired/)).toBeVisible();
  await expect(button(page, "Open swap in builder")).toBeHidden();
  await button(page, "Preview swap").click();
  const data = await page.getByRole("region", { name: "Swap routes" }).locator("pre").innerText();
  expect(data.startsWith("0x7ff36ab5" + word(199000000n))).toBe(true);
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(new RegExp(uni, "i"));
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0.125");
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(data);
  expect(requests).toEqual([]);
});

test("compares two direct pools only after validation and lets the user choose the other route", async ({
  page,
  baseURL,
}) => {
  const { requests } = await setup(page, baseURL!);
  await mainnet(page, true);
  await button(page, "Swap").click();
  await page.getByLabel("Pay ETH").fill("0.125");
  await page.getByLabel("Recipient of USDC").fill(recipient);
  await page.getByLabel("Slippage (bps)").fill("501");
  await button(page, "Compare quotes").click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Slippage");
  expect(requests).toEqual([]);
  await page.getByLabel("Slippage (bps)").fill("50");
  await button(page, "Compare quotes").click();
  await expect(page.getByText("208.95 USDC", { exact: true })).toBeVisible();
  expect(
    requests
      .filter((r) => r.method === "eth_call")
      .map((r) => r.to)
      .sort(),
  ).toEqual([uni, sushi]);
  expect(JSON.stringify(requests)).not.toContain(recipient.slice(2));
  await page.getByRole("button", { name: /Uniswap V2/ }).click();
  await expect(page.getByText("199 USDC", { exact: true })).toBeVisible();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(new RegExp(uni, "i"));
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(/^0x7ff36ab5/);
  expect(requests.map((r) => r.method).sort()).toEqual([
    "eth_call",
    "eth_call",
    "eth_chainId",
    "eth_chainId",
  ]);
});

test("USDC allowance lookup and a limited approval are separate explicit actions", async ({
  page,
  baseURL,
}) => {
  const { requests } = await setup(page, baseURL!);
  await mainnet(page, true);
  await button(page, "Swap").click();
  await button(page, "Pay USDC").click();
  await page.getByLabel("Pay USDC").fill("10");
  await page.getByLabel("Recipient of ETH").fill(recipient);
  await button(page, "Compare quotes").click();
  await page.getByLabel("Owner for allowance lookup").fill(owner);
  expect(requests).toHaveLength(4);
  await button(page, "Check allowance").click();
  await expect(page.getByText(/0 USDC allowed/)).toBeVisible();
  await expect(page.getByText(/Swapping from this owner may revert/)).toBeVisible();
  await button(page, "Open exact approval in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(new RegExp(usdc, "i"));
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0");
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(
    "0x095ea7b3" + address(sushi) + word(10_000_000n),
  );
  expect(requests).toHaveLength(6);
  expect(requests.every((r) => ["eth_chainId", "eth_call"].includes(r.method))).toBe(true);
});

test("wrong network blocks calls and edited input discards delayed quotes", async ({ page, baseURL }) => {
  const { requests, responses } = await setup(page, baseURL!);
  await mainnet(page, true);
  await button(page, "Swap").click();
  await page.getByLabel("Pay ETH").fill("0.125");
  await page.getByLabel("Recipient of USDC").fill(recipient);
  responses.chainId = "0xaa36a7";
  await button(page, "Compare quotes").click();
  await expect(page.getByText(/No valid quotes/)).toBeVisible();
  expect(requests.map((r) => r.method)).toEqual(["eth_chainId", "eth_chainId"]);
  responses.chainId = "0x1";
  let release!: () => void;
  responses.wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await button(page, "Compare quotes").click();
  await expect.poll(() => requests.length).toBe(6);
  await page.getByLabel("Pay ETH").fill("0.25");
  release();
  await page.waitForLoadState("networkidle");
  await expect(button(page, "Open swap in builder")).toBeHidden();
});

test("bridge selects the matching L1 deployment and builds a local deposit for the L2 address", async ({
  page,
  baseURL,
}) => {
  const { requests } = await setup(page, baseURL!);
  await button(page, "Bridge").click();
  await expect(page.getByText(/0xfbb0621e0b23b5478b630bd55a5f21f67730b0f1/i)).toBeVisible();
  await page.getByLabel("L2 recipient").fill(recipient);
  await page.getByLabel("Deposit amount (ETH)").fill("0.01");
  await button(page, "Preview deposit").click();
  await expect(button(page, "Open deposit in builder")).toBeVisible();
  await page.getByLabel("Destination network").selectOption("base");
  await expect(page.getByLabel("L2 recipient")).toHaveValue("");
  await expect(button(page, "Open deposit in builder")).toBeHidden();
  await mainnet(page);
  await button(page, "Bridge").click();
  await page.getByLabel("Destination network").selectOption("base");
  await page.getByLabel("L2 recipient").fill(recipient);
  await page.getByLabel("Deposit amount (ETH)").fill("0.01");
  await button(page, "Preview deposit").click();
  const data = await page.getByRole("region", { name: "Deposit route" }).locator("pre").innerText();
  expect(data.slice(10)).toBe(address(recipient) + word(200000n) + word(96n) + word(0n));
  await button(page, "Open deposit in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x3154cf16ccdb4c6d922629664174b904d80f2c35/i,
  );
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0.01");
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(data);
  expect(requests).toEqual([]);
});

async function changeChain(page: Page, from: string, to: string) {
  await page.getByRole("banner").getByRole("button", { name: from, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Network" });
  await dialog.getByRole("button", { name: to, exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("Base compares a direct pair with WETH, selects the higher output and preserves the token call", async ({
  page,
  baseURL,
}) => {
  const { requests, responses } = await setup(page, baseURL!);
  responses.chainId = "0x2105";
  await changeChain(page, "Sepolia", "Base");
  await button(page, "Swap").click();
  await expect(button(page, "Compare quotes")).toBeHidden();
  await page.getByRole("banner").getByRole("button", { name: "Base", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Network" });
  await dialog.getByRole("checkbox", { name: /Enable online tools/ }).check();
  await dialog.getByRole("button", { name: "Go online on mainnet" }).click();
  await button(page, "Swap").click();
  await page.getByRole("combobox", { name: "Pay token" }).selectOption("USDC");
  await page.getByRole("combobox", { name: "Receive token" }).selectOption("cbBTC");
  await page.getByRole("combobox", { name: "Swap path" }).selectOption({ label: "Direct and via WETH" });
  await page.getByLabel("Pay USDC").fill("10");
  await page.getByLabel("Recipient of cbBTC").fill(recipient);
  expect(requests).toEqual([]);
  await button(page, "Compare quotes").click();
  await expect(page.getByText("0.00001194 cbBTC", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Uniswap V2 · via WETH/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: /SushiSwap V2 · via WETH/ }).click();
  await expect(page.getByText("0.00001095 cbBTC", { exact: true })).toBeVisible();
  const selected = page.getByRole("region", { name: "Swap routes" }).locator("dl");
  await expect(selected.getByText("SushiSwap V2", { exact: true })).toBeVisible();
  await expect(selected.getByText(new RegExp(baseSushi, "i"))).toBeVisible();
  await page.getByRole("button", { name: /Uniswap V2 · direct/ }).click();
  await expect(page.getByText("0.00000995 cbBTC", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Uniswap V2 · via WETH/ }).click();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(new RegExp(baseRouter, "i"));
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0");
  const encoded = await page.getByLabel("Calldata", { exact: true }).inputValue();
  expect(encoded.startsWith("0x38ed1739" + word(10000000n) + word(1194n))).toBe(true);
  expect(encoded.endsWith(word(3n) + address(baseUsdc) + address(opWeth) + address(cbBTC))).toBe(true);
  expect(
    requests
      .filter((r) => r.method === "eth_call")
      .map((r) => r.to)
      .sort(),
  ).toEqual([baseRouter, baseRouter, baseSushi, baseSushi]);
  expect(requests.filter((r) => r.method === "eth_chainId")).toHaveLength(4);
  expect(requests).toHaveLength(8);
});

test("L2 manual quotes stay offline and network changes clear amounts, endpoints and approvals", async ({
  page,
  baseURL,
}) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "OP Mainnet");
  await button(page, "Swap").click();
  await page.getByRole("combobox", { name: "Pay token" }).selectOption("OP");
  await page.getByRole("combobox", { name: "Swap path" }).selectOption({ label: "Via WETH" });
  await page.getByLabel("Pay OP").fill("1.25");
  await page.getByLabel("Recipient of USDC").fill(recipient);
  await page.getByLabel("External quote (USDC)").fill("2.50");
  await button(page, "Preview swap").click();
  await expect(button(page, "Open exact approval in builder")).toBeVisible();
  await expect(page.getByText("OP → WETH → USDC", { exact: true })).toBeVisible();
  await expect(page.getByText(/0x4a7b5da61326a6379179b40d00f57e5bbdc962c2/i)).toBeVisible();
  await changeChain(page, "OP Mainnet", "Arbitrum One");
  await button(page, "Swap").click();
  await expect(page.getByLabel("Pay ETH")).toHaveValue("");
  await expect(button(page, "Open exact approval in builder")).toBeHidden();
  await expect(page.getByText(/0xaf88d065e77c8cc2239327c5edb3a432268e5831/i)).toBeVisible();
  await changeChain(page, "Arbitrum One", "Arbitrum Sepolia");
  await button(page, "Swap").click();
  await expect(page.getByText(/Sepolia pools are unsupported/)).toBeVisible();
  expect(requests).toEqual([]);
});

test("Unichain prepares UNI swaps offline and Zora names its bridged USDzC explicitly", async ({
  page,
  baseURL,
}) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "Unichain");
  await button(page, "Swap").click();
  await page.getByRole("combobox", { name: "Pay token" }).selectOption("UNI");
  await page.getByLabel("Pay UNI").fill("0.5");
  await page.getByLabel("Recipient of USDC").fill(recipient);
  await page.getByLabel("External quote (USDC)").fill("2");
  await button(page, "Preview swap").click();
  await expect(page.getByText(/0x284f11109359a7e1306c3e447ef14d38400063ff/i)).toBeVisible();
  await expect(button(page, "Open exact approval in builder")).toBeVisible();
  await changeChain(page, "Unichain", "Zora");
  await button(page, "Swap").click();
  await expect(page.getByRole("combobox", { name: "Receive token" })).toHaveValue("USDzC");
  await expect(page.getByText(/USDzC on Zora is USDC bridged from Ethereum/)).toBeVisible();
  await expect(page.getByRole("option", { name: "USDC", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Pay ETH")).toHaveValue("");
  await page.getByLabel("Pay ETH").fill("0.001");
  await page.getByLabel("Recipient of USDzC").fill(recipient);
  await page.getByLabel("External quote (USDzC)").fill("1.0000001");
  await button(page, "Preview swap").click();
  await expect(page.locator("form").getByRole("alert")).toContainText("6 decimal places");
  await page.getByLabel("External quote (USDzC)").fill("1");
  await button(page, "Preview swap").click();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0xa00f34a632630efd15223b1968358ba4845beec7/i,
  );
  const data = await page.getByLabel("Calldata", { exact: true }).inputValue();
  expect(data.endsWith(address(opWeth) + address("0xcccccccc7021b32ebb4e8c08314bd62f7c653ec4"))).toBe(true);
  expect(requests).toEqual([]);
});

test("WETH conversion on Zora is local, pays the caller and clears drafts between actions", async ({
  page,
  baseURL,
}) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "Zora");
  await button(page, "Swap").click();
  await button(page, "Wrap ETH").click();
  await page.getByLabel("Amount (ETH)").fill("0.125");
  await button(page, "Preview wrap").click();
  const conversion = page.getByRole("region", { name: "WETH conversion" });
  await expect(conversion).toContainText("Calling account");
  await expect(conversion).toContainText("0.125 WETH");
  await expect(conversion.locator("pre")).toHaveText("0xd0e30db0");
  await expect(page.getByLabel("Recipient of USDzC")).toBeHidden();
  await button(page, "Unwrap WETH").click();
  await expect(conversion.locator("pre")).toBeHidden();
  await expect(page.getByLabel("Amount (WETH)")).toHaveValue("");
  await page.getByLabel("Amount (WETH)").fill("0.000000000000000001");
  await button(page, "Preview unwrap").click();
  await button(page, "Open unwrap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(opWeth);
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0");
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue("0x2e1a7d4d" + word(1n));
  await changeChain(page, "Zora", "Zora Sepolia");
  await button(page, "Swap").click();
  await expect(button(page, "Wrap ETH")).toBeHidden();
  await changeChain(page, "Zora Sepolia", "Unichain Sepolia");
  await button(page, "Swap").click();
  await expect(button(page, "Unwrap WETH")).toBeHidden();
  expect(requests).toEqual([]);
});

test("World Chain compares V3 pools by eth_call and carries a single deadline-protected call to Builder", async ({
  page,
  baseURL,
}) => {
  const { requests, responses } = await setup(page, baseURL!);
  responses.chainId = "0x1e0";
  await changeChain(page, "Sepolia", "World Chain");
  await button(page, "Swap").click();
  await expect(button(page, "V2 trade")).toBeVisible();
  await expect(button(page, "V3 trade")).toHaveAttribute("aria-pressed", "true");
  await button(page, "V2 trade").click();
  await expect(page.getByRole("combobox", { name: "Pay token" })).toHaveValue("ETH");
  await button(page, "V3 trade").click();
  await expect(button(page, "Compare quotes")).toBeHidden();
  await expect(page.getByRole("combobox", { name: "Pay token" })).toHaveValue("WETH");
  await page.getByRole("banner").getByRole("button", { name: "World Chain", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Network" });
  await dialog.getByRole("checkbox", { name: /Enable online tools/ }).check();
  await dialog.getByRole("button", { name: "Go online on mainnet" }).click();
  await button(page, "Swap").click();
  await page.getByLabel("Pay WETH").fill("0.1");
  await page.getByLabel("Recipient of USDC").fill(recipient);
  expect(requests).toEqual([]);
  await button(page, "Compare quotes").click();
  await expect(page.getByText("1.99 USDC", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Uniswap V3 · 0.05%/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "Open exact approval in builder")).toBeVisible();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x091ad9e2e6e5ed44c1c66db50e49a601f9f36cf6/i,
  );
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0");
  const data = await page.getByLabel("Calldata", { exact: true }).inputValue();
  expect(data.startsWith("0x5ae401dc")).toBe(true);
  expect(data).toContain(
    "04e45aaf" + address(opWeth) + address("0x79a02482a880bce3f13e09da970dc34db4cd24d1"),
  );
  expect(data).toContain(word(500n) + address(recipient) + word(100000000000000000n) + word(1990000n));
  expect(requests.filter(({ method }) => method === "eth_chainId")).toHaveLength(4);
  expect(requests.filter(({ method }) => method === "eth_call")).toHaveLength(4);
  expect(requests).toHaveLength(8);
  expect(JSON.stringify(requests)).not.toContain(recipient.slice(2));
});

test("switching V2/V3 invalidates the manual quote and Mode preserves its tuple route offline", async ({
  page,
  baseURL,
}) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "Base");
  await button(page, "Swap").click();
  await button(page, "V3 trade").click();
  await page.getByRole("combobox", { name: "V3 pool fee" }).selectOption("500");
  await page.getByLabel("Pay WETH").fill("0.1");
  await page.getByLabel("Recipient of USDC").fill(recipient);
  await page.getByLabel("External quote (USDC)").fill("1");
  await button(page, "Preview swap").click();
  await expect(button(page, "Open swap in builder")).toBeVisible();
  await button(page, "V2 trade").click();
  await expect(page.getByLabel("Pay ETH")).toHaveValue("");
  await expect(button(page, "Open swap in builder")).toBeHidden();
  await changeChain(page, "Base", "Mode Mainnet");
  await button(page, "Swap").click();
  await expect(button(page, "V3 trade")).toBeHidden();
  await page.getByRole("combobox", { name: "Swap path" }).selectOption("MODE");
  await page.getByLabel("Pay ETH").fill("0.1");
  await page.getByLabel("Recipient of USDC").fill(recipient);
  await page.getByLabel("External quote (USDC)").fill("1");
  await button(page, "Preview swap").click();
  await expect(page.getByText("WETH → MODE → USDC", { exact: true })).toBeVisible();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x3a63171dd9bebf4d07bc782fecc7eb0b890c2a45/i,
  );
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0.1");
  const data = await page.getByLabel("Calldata", { exact: true }).inputValue();
  const mode = address("0xdfc7c877a950e49d2610114102175a06c2e3167a");
  const stable = address("0xd988097fb8612cc24eec14542bc03424c656005f");
  expect(data.endsWith(word(2n) + address(opWeth) + mode + word(0n) + mode + stable + word(0n))).toBe(true);
  expect(requests).toEqual([]);
});

test("Ink separates USDC.e and native USDC and clears drafts between venues offline", async ({
  page,
  baseURL,
}) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "Ink");
  await button(page, "Swap").click();
  await expect(button(page, "V2 trade")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "V3 trade")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Receive token" })).toHaveValue("USDC");
  await page.getByLabel("Pay ETH").fill("0.1");
  await page.getByLabel("Recipient of USDC").fill(recipient);
  await page.getByLabel("External quote (USDC)").fill("2");
  await button(page, "Preview swap").click();
  await expect(button(page, "Open swap in builder")).toBeVisible();
  await button(page, "Velodrome").click();
  await expect(page.getByLabel("Pay ETH")).toHaveValue("");
  await expect(button(page, "Open swap in builder")).toBeHidden();
  await page.getByRole("combobox", { name: "Receive token" }).selectOption("USDC.e");
  await expect(page.getByText(/USDC.e is bridged/)).toBeVisible();
  await page.getByLabel("Pay ETH").fill("0.1");
  await page.getByLabel("Recipient of USDC.e").fill(recipient);
  await page.getByLabel("External quote (USDC.e)").fill("1");
  await button(page, "Preview swap").click();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x3a63171dd9bebf4d07bc782fecc7eb0b890c2a45/i,
  );
  const data = await page.getByLabel("Calldata", { exact: true }).inputValue();
  const bridged = address("0xf1815bd50389c46847f0bda824ec8da914045d14");
  expect(data.endsWith(word(1n) + address(opWeth) + bridged + word(0n))).toBe(true);
  await changeChain(page, "Ink", "Ink Sepolia");
  await button(page, "Swap").click();
  await expect(button(page, "Velodrome")).toBeHidden();
  expect(requests).toEqual([]);
});

test("Linea prepares an exact V3 approval locally and disables trading on its testnet", async ({
  page,
  baseURL,
}) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "Linea");
  await button(page, "Swap").click();
  await expect(button(page, "V2 trade")).toBeVisible();
  await expect(button(page, "Velodrome")).toBeHidden();
  await button(page, "V3 trade").click();
  await page.getByRole("combobox", { name: "Pay token" }).selectOption("LINEA");
  await page.getByLabel("Pay LINEA").fill("0.000000000000000001");
  await page.getByLabel("Recipient of USDC").fill(recipient);
  await page.getByLabel("External quote (USDC)").fill("0.000001");
  await button(page, "Preview swap").click();
  await button(page, "Open exact approval in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x1789e0043623282d5dcc7f213d703c6d8bafbb04/i,
  );
  const spender = address("0x3d4e44eb1374240ce5f1b871ab261cd16335b76a");
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue("0x095ea7b3" + spender + word(1n));
  await changeChain(page, "Linea", "Linea Sepolia");
  await button(page, "Swap").click();
  await expect(page.getByText(/Sepolia pools are unsupported/)).toBeVisible();
  expect(requests).toEqual([]);
});

test("Katana and Metal L2 keep their vault and bridged token routes offline", async ({ page, baseURL }) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "Katana");
  await button(page, "Swap").click();
  await expect(page.getByRole("combobox", { name: "Receive token" })).toHaveValue("vbUSDC");
  await expect(page.getByRole("combobox", { name: "Router" })).toHaveValue("SushiSwap V2");
  await expect(page.getByText(/WETH is vbETH/)).toBeVisible();
  await expect(button(page, "V3 trade")).toBeHidden();
  await page.getByLabel("Pay ETH").fill("0.001");
  await page.getByLabel("Recipient of vbUSDC").fill(recipient);
  await page.getByLabel("External quote (vbUSDC)").fill("1.000001");
  await button(page, "Preview swap").click();
  await expect(page.getByText("0.995001 vbUSDC", { exact: true })).toBeVisible();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x69cc349932ae18ed406eeb917d79b9b3033fb68e/i,
  );
  const data = await page.getByLabel("Calldata", { exact: true }).inputValue();
  expect(
    data.endsWith(
      word(2n) +
        address("0xee7d8bcfb72bc1880d0cf19822eb0a2e6577ab62") +
        address("0x203a662b0bd271a6ed5a60edfbd04bfce608fd36"),
    ),
  ).toBe(true);
  await changeChain(page, "Katana", "Metal L2");
  await button(page, "Swap").click();
  await expect(button(page, "Velodrome")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("combobox", { name: "Receive token" })).toHaveValue("USDC.e");
  await expect(page.getByText(/Check available liquidity on Metal L2/)).toBeVisible();
  await page.getByRole("combobox", { name: "Pay token" }).selectOption("MTL");
  await page.getByLabel("Pay MTL").fill("0.00000001");
  await page.getByLabel("Recipient of USDC.e").fill(recipient);
  await page.getByLabel("External quote (USDC.e)").fill("0.000001");
  await button(page, "Preview swap").click();
  await button(page, "Open exact approval in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0xbcfc435d8f276585f6431fc1b9ee9a850b5c00a9/i,
  );
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(
    "0x095ea7b3" + address("0x3a63171dd9bebf4d07bc782fecc7eb0b890c2a45") + word(1n),
  );
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => Reflect.get(window, "walletCalls"))).toEqual([]);
});

test("Morph routes bridged USDT.e into USDT0 through native USDC offline", async ({ page, baseURL }) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "Morph");
  await button(page, "Swap").click();
  await expect(button(page, "V3 trade")).toBeHidden();
  await page.getByRole("combobox", { name: "Pay token" }).selectOption("USDT.e");
  await page.getByRole("combobox", { name: "Receive token" }).selectOption("USDT0");
  await page.getByLabel("Swap path").selectOption("USDC");
  await expect(page.getByText(/USDT.e is bridged/)).toBeVisible();
  await page.getByLabel("Pay USDT.e").fill("1.25");
  await page.getByLabel("Recipient of USDT0").fill(recipient);
  await page.getByLabel("External quote (USDT0)").fill("1");
  await button(page, "Preview swap").click();
  await expect(button(page, "Open exact approval in builder")).toBeVisible();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x81606e6f8aad6c75c2f383ea595c2b9f8ce8ae3a/i,
  );
  const data = await page.getByLabel("Calldata", { exact: true }).inputValue();
  const path = [
    "0xc7d67a9cbb121b3b0b9c053dd9f469523243379a",
    "0xcfb1186f4e93d60e60a8bdd997427d1f33bc372b",
    "0xe7cd86e13ac4309349f30b3435a9d337750fc82d",
  ];
  expect(data.endsWith(word(3n) + path.map(address).join(""))).toBe(true);
  expect(data.startsWith("0x38ed1739" + word(1250000n) + word(995000n))).toBe(true);
  await changeChain(page, "Morph", "Morph Hoodi");
  await button(page, "Swap").click();
  await expect(button(page, "V2 trade")).toBeHidden();
  expect(requests).toEqual([]);
});

for (const [network, receive, wrapped, router] of [
  [
    "Boba Network",
    "USDC.e",
    "0xdeaddeaddeaddeaddeaddeaddeaddeaddead0000",
    "0x759e8b0cb9d65291e258ae3e043258ae1dd0df16",
  ],
  [
    "LightLink Phoenix",
    "USDC.e",
    "0x7ebef2a4b1b09381ec5b9df8c5c6f2dbeca59c73",
    "0xaa52bb8110fe38d0d2d2af0b85c3a3ee622ca455",
  ],
  [
    "Hemi",
    "USDC.e",
    opWeth,
    "0x864ddc9b50b9a0df676d826c9b9ede9f8913a160",
  ],
  [
    "Taiko Mainnet",
    "USDC.e",
    "0xa51894664a773981c6c112c43ce576f315d5b1b6",
    "0xdd489c75be1039ec7d843a6ac2fd658350b067cf",
  ],
  [
    "ZKsync Era",
    "USDC",
    "0x5aea5775959fbc2557cc8789bc1bf90a239d9a91",
    "0x99c56385dabce3e81d8499d0b8d0257abc07e8a3",
  ],
] as const) {
  test(network + " prepares V3-only WETH swaps offline", async ({ page, baseURL }) => {
    const { requests } = await setup(page, baseURL!);
    await changeChain(page, "Sepolia", network);
    await button(page, "Swap").click();
    await expect(button(page, "V2 trade")).toBeHidden();
    await expect(button(page, "V3 trade")).toHaveAttribute("aria-pressed", "true");
    await expect(button(page, "Velodrome")).toBeHidden();
    await expect(page.getByRole("combobox", { name: "Swap path" })).toBeHidden();
    await expect(page.getByRole("combobox", { name: "Pay token" })).toHaveValue("WETH");
    await expect(page.getByRole("combobox", { name: "Receive token" })).toHaveValue(receive);
    await expect(page.getByRole("option", { name: "ETH", exact: true })).toHaveCount(0);
    await expect(page.getByText(new RegExp(wrapped, "i"))).toBeVisible();
    if (receive === "USDC.e") {
      await expect(page.getByText(/USDC.e is bridged/)).toBeVisible();
    } else {
      await expect(page.getByText(/ZKsync Era supports EIP-1559/)).toBeVisible();
    }
    if (network === "Boba Network") {
      const payToken = page.getByRole("combobox", { name: "Pay token" });
      await expect(payToken.getByRole("option")).toHaveCount(6);
      await payToken.selectOption("BOBA");
      await expect(page.getByText(/0xa18bf3994c0cc6e3b63ac420308e5383f53120d7/i)).toBeVisible();
      await payToken.selectOption("WETH");
    }
    if (network === "Hemi") {
      const payToken = page.getByRole("combobox", { name: "Pay token" });
      await expect(payToken.getByRole("option")).toHaveCount(25);
      await expect(payToken.getByRole("option").nth(2)).toHaveText("AAVE");
      await payToken.selectOption("cbBTC");
      await expect(page.getByText(/OFT version has a separate contract/)).toBeVisible();
      await expect(page.getByText(/0x1596be338b999e2376675c908168a7548c8b0525/i)).toBeVisible();
      await payToken.selectOption("WETH");
    }
    await page.getByLabel("Pay WETH").fill("0.1");
    await page.getByLabel("Recipient of " + receive).fill(recipient);
    await page.getByLabel("External quote (" + receive + ")").fill("1.000001");
    await button(page, "Preview swap").click();
    await expect(page.getByText("0.995001 " + receive, { exact: true })).toBeVisible();
    await expect(button(page, "Open exact approval in builder")).toBeVisible();
    await button(page, "Open swap in builder").click();
    await expect(page.getByLabel("Destination address")).toHaveValue(new RegExp(router, "i"));
    await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0");
    const data = await page.getByLabel("Calldata", { exact: true }).inputValue();
    expect(data.startsWith("0x5ae401dc")).toBe(true);
    expect(data).toContain("04e45aaf" + address(wrapped));
    expect(requests).toEqual([]);
    expect(await page.evaluate(() => Reflect.get(window, "walletCalls"))).toEqual([]);
  });
}

test("Robinhood Chain uses USDG and separates V2 native inputs from V3 WETH", async ({ page, baseURL }) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "Robinhood Chain");
  await button(page, "Swap").click();
  await expect(page.getByRole("combobox", { name: "Receive token" })).toHaveValue("USDG");
  await expect(page.getByText(/USDG is Global Dollar/)).toBeVisible();
  await page.getByLabel("Pay ETH").fill("0.1");
  await page.getByLabel("Recipient of USDG").fill(recipient);
  await page.getByLabel("External quote (USDG)").fill("1.000001");
  await button(page, "Preview swap").click();
  await expect(page.getByText("0.995001 USDG", { exact: true })).toBeVisible();
  await button(page, "V3 trade").click();
  await expect(page.getByLabel("Pay WETH")).toHaveValue("");
  await expect(button(page, "Open swap in builder")).toHaveCount(0);
  await page.getByLabel("Pay WETH").fill("0.25");
  await page.getByLabel("Recipient of USDG").fill(recipient);
  await page.getByLabel("External quote (USDG)").fill("1");
  await button(page, "Preview swap").click();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0xcaf681a66d020601342297493863e78c959e5cb2/i,
  );
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0");
  expect(requests).toEqual([]);
});

test("Soneium builds a bridged USDC.e swap offline and clears it on Minato", async ({ page, baseURL }) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "Soneium");
  await button(page, "Swap").click();
  await expect(page.getByRole("combobox", { name: "Receive token" })).toHaveValue("USDC.e");
  await expect(page.getByText(/USDC.e is bridged/)).toBeVisible();
  await expect(page.getByText(/Native USDC has a separate contract/)).toBeHidden();
  await expect(page.getByRole("option", { name: "USDC", exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Swap path" }).selectOption("rETH");
  await page.getByLabel("Pay ETH").fill("0.1");
  await page.getByLabel("Recipient of USDC.e").fill(recipient);
  await page.getByLabel("External quote (USDC.e)").fill("1.000001");
  await button(page, "Preview swap").click();
  await expect(page.getByText("0.995001 USDC.e", { exact: true })).toBeVisible();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x273f68c234fa55b550b40e563c4a488e0d334320/i,
  );
  const data = await page.getByLabel("Calldata", { exact: true }).inputValue();
  const reth = address("0x94cac393f3444cef63a651ffc18497e7e8bd036a");
  const bridged = address("0xba9986d2381edf1da03b0b9c1f8b00dc4aacc369");
  expect(data.endsWith(word(3n) + address(opWeth) + reth + bridged)).toBe(true);
  await changeChain(page, "Soneium", "Soneium Minato");
  await button(page, "Swap").click();
  await expect(button(page, "V2 trade")).toBeHidden();
  await expect(button(page, "Wrap ETH")).toBeHidden();
  expect(requests).toEqual([]);
});

test("MegaETH preserves exact USDT0 and USDm units in offline V3 calldata", async ({ page, baseURL }) => {
  const { requests } = await setup(page, baseURL!);
  await changeChain(page, "Sepolia", "MegaETH");
  await button(page, "Swap").click();
  await button(page, "V3 trade").click();
  await expect(page.getByRole("combobox", { name: "Receive token" })).toHaveValue("USDm");
  await expect(page.getByText(/USDm is MegaUSD/)).toBeVisible();
  await page.getByRole("combobox", { name: "Pay token" }).selectOption("USDT0");
  await page.getByRole("combobox", { name: "V3 pool fee" }).selectOption("500");
  await page.getByLabel("Pay USDT0").fill("1");
  await page.getByLabel("Recipient of USDm").fill(recipient);
  await page.getByLabel("External quote (USDm)").fill("1.000000000000000001");
  await button(page, "Preview swap").click();
  await expect(button(page, "Open exact approval in builder")).toBeVisible();
  await button(page, "Open swap in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0x48020de9208bafc183f5cad5118ffbe8f0f913f5/i,
  );
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0");
  const data = await page.getByLabel("Calldata", { exact: true }).inputValue();
  const usdt0 = address("0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb");
  const usdm = address("0xfafddbb3fc7688494971a79cc65dca3ef82079e7");
  expect(data).toContain("04e45aaf" + usdt0 + usdm + word(500n));
  expect(data).toContain(address(recipient) + word(1000000n) + word(995000000000000001n));
  await changeChain(page, "MegaETH", "MegaETH Testnet");
  await button(page, "Swap").click();
  await expect(button(page, "V3 trade")).toBeHidden();
  await expect(button(page, "Wrap ETH")).toBeHidden();
  expect(requests).toEqual([]);
});
