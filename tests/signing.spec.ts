import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const recipient = "0x1111111111111111111111111111111111111111";
const token = "0x2222222222222222222222222222222222222222";

async function openOffline(page: Page, baseURL: string) {
  const calls: string[] = [];
  const origin = new URL(baseURL).origin;
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && request.method() === "GET") return route.continue();
    calls.push(request.method() + " " + url.origin);
    return route.abort();
  });
  await page.addInitScript(() => {
    const walletCalls: string[] = [];
    Object.assign(window, {
      walletCalls,
      ethereum: {
        on() {},
        removeListener() {},
        async request({ method }: { method: string }) {
          walletCalls.push(method);
          throw new Error("Unexpected wallet call in offline mode");
        },
      },
    });
  });

  await page.goto("/");
  const banner = page.getByRole("banner");
  await page.getByLabel("Recipient address").fill(token);
  await banner.getByRole("button", { name: /Sepolia/ }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Ethereum Mainnet/ })
    .click();
  await expect(banner.getByRole("button", { name: /Mainnet/ })).toBeVisible();
  await expect(page.getByLabel("Recipient address")).toHaveValue("");
  await expect(banner.getByRole("button", { name: /^Connect/ })).toBeHidden();
  await expect(page.getByRole("button", { name: "Simulate" })).toBeHidden();
  await page.getByRole("button", { name: "Contract", exact: true }).click();
  await expect(page.getByRole("button", { name: "Read", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Read contract" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Build contract call" })).toBeVisible();
  await page.getByRole("button", { name: "Transfer", exact: true }).click();
  return calls;
}

async function checkOffline(page: Page, calls: string[]) {
  expect(calls).toEqual([]);
  expect(
    await page.evaluate(() => (window as typeof window & { walletCalls: string[] }).walletCalls),
  ).toEqual([]);
  expect(await page.pageErrors()).toEqual([]);
}

async function prepareFile(page: Page, gasLimit: string) {
  await page.getByRole("button", { name: "Review transaction" }).click();
  await page.getByRole("button", { name: "Prepare signing file" }).click();
  await page.getByLabel("Nonce").fill("7");
  await page.getByLabel("Gas limit").fill(gasLimit);
  await page.getByLabel("Max fee (Gwei)").fill("30");
  await page.getByLabel("Priority fee (Gwei)").fill("1.5");
}

async function downloadText(page: Page, format: "JSON" | "HEX") {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download " + format }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(new RegExp("\\." + format.toLowerCase() + "$"));
  return (await readFile(await download.path(), "utf8")).trim();
}

for (const [name, chainId, offline] of [
  ["OP Mainnet", 10, true],
  ["Base", 8453, true],
  ["Arbitrum One", 42161, true],
  ["OP Sepolia", 11155420, false],
  ["Base Sepolia", 84532, false],
  ["Arbitrum Sepolia", 421614, false],
  ["Unichain", 130, true],
  ["Zora", 7777777, true],
  ["Unichain Sepolia", 1301, false],
  ["Zora Sepolia", 999999999, false],
  ["World Chain", 480, true],
  ["Mode Mainnet", 34443, true],
  ["World Chain Sepolia", 4801, false],
  ["Mode Sepolia", 919, false],
  ["Ink", 57073, true],
  ["Linea", 59144, true],
  ["Ink Sepolia", 763373, false],
  ["Linea Sepolia", 59141, false],
  ["Soneium", 1868, true],
  ["MegaETH", 4326, true],
  ["Soneium Minato", 1946, false],
  ["MegaETH Testnet", 6343, false],
  ["Morph", 2818, true],
  ["Metal L2", 1750, true],
  ["Katana", 747474, true],
  ["Metal L2 Testnet", 1740, false],
  ["Katana Bokuto", 737373, false],
  ["Taiko Mainnet", 167000, true],
  ["ZKsync Era", 324, true],
  ["Settlus", 5371, true],
  ["Taiko Hoodi", 167013, false],
  ["ZKsync Era Testnet", 312, false],
  ["Settlus Sepolia", 5373, false],
  ["Hemi", 43111, true],
  ["Hemi Sepolia", 743111, false],
  ["LightLink Phoenix", 1890, true],
  ["LightLink Pegasus", 1891, false],
  ["Codex", 81224, true],
  ["Codex Testnet", 812242, false],
  ["Boba Network", 288, true],
  ["Boba Sepolia", 28882, false],
  ["Edge", 3343, true],
  ["Edge Testnet", 33431, false],
  ["Shape", 360, true],
  ["Robinhood Chain", 4663, true],
  ["Morph Hoodi", 2910, false],
  ["Shape Sepolia", 11011, false],
  ["Robinhood Chain Testnet", 46630, false],
] as const) {
  test(name + " binds both unsigned downloads to the selected network", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const calls = await openOffline(page, baseURL!);
    await page.getByRole("banner").getByRole("button", { name: "Mainnet" }).click();
    const picker = page.getByRole("dialog", { name: "Network" });
    await expect(picker.getByRole("button", { pressed: true })).toHaveAccessibleName("Ethereum Mainnet");
    await picker.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("banner").getByRole("button", { name, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Simulate" })).toHaveCount(offline ? 0 : 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByLabel("Recipient address").fill(recipient);
    await page.getByLabel("Amount").fill("0.1");
    await prepareFile(page, "100000");
    await page.getByRole("button", { name: "Preview signing file" }).click();
    const preview = page.getByRole("dialog");
    await expect(preview).toContainText(name + " · " + chainId);
    await expect(preview).toContainText(
      name.startsWith("Arbitrum")
        ? "Arbitrum gas estimates"
        : name.startsWith("MegaETH")
          ? "Use a fresh MegaETH fee estimate"
          : /^(Morph|Robinhood|Katana|Taiko|ZKsync)/.test(name)
            ? "Use a fresh estimate on this network"
            : name.startsWith("Linea")
              ? "Use a fresh Linea fee estimate"
              : "L2 execution only",
    );
    const json = await downloadText(page, "JSON");
    expect(JSON.parse(json)).toMatchObject({
      chainId: "0x" + chainId.toString(16),
      to: recipient,
      value: "0x" + (10n ** 17n).toString(16),
    });
    expect(JSON.parse(json)).toEqual(JSON.parse(await preview.locator("pre").innerText()));
    await preview.getByRole("button", { name: "HEX", exact: true }).click();
    const hex = await downloadText(page, "HEX");
    expect(hex).toBe(await preview.locator("pre").innerText());
    expect(hex.startsWith("0x02")).toBe(true);
    await checkOffline(page, calls);
  });
}

test("consent stays on one network and expires on switching back", async ({ page, baseURL }) => {
  const calls = await openOffline(page, baseURL!);
  const header = page.getByRole("banner");
  const picker = page.getByRole("dialog", { name: "Network" });
  const open = (name: string) => header.getByRole("button", { name, exact: true }).click();
  const choose = (name: string) => picker.getByRole("button", { name, exact: true }).click();
  await open("Mainnet");
  await choose("Base");
  await open("Base");
  await expect(picker).toContainText("https://mainnet.base.org");
  await picker.getByRole("checkbox").check();
  await choose("Go online on mainnet");
  await expect(page.getByRole("button", { name: "Simulate" })).toBeVisible();
  await open("Base");
  await expect(picker.getByRole("link", { name: "Explorer" })).toHaveAttribute(
    "href",
    /^https:\/\/basescan\.org\/?$/,
  );
  await choose("OP Mainnet");
  await expect(header.getByRole("button", { name: "Connect wallet" })).toBeHidden();
  await open("OP Mainnet");
  await expect(picker.getByRole("checkbox")).not.toBeChecked();
  await choose("Base");
  await open("Base");
  await expect(picker.getByRole("button", { name: "Go online on mainnet" })).toBeDisabled();
  await checkOffline(page, calls);
});

test("exports identical unsigned mainnet ETH fields in the preview and both downloads", async ({
  page,
  baseURL,
}) => {
  const calls = await openOffline(page, baseURL!);
  await page.getByLabel("Recipient address").fill(recipient);
  await page.getByLabel("Amount").fill("1.000000000000000001");
  await prepareFile(page, "21000");
  const preview = page.getByRole("button", { name: "Preview signing file" });
  await page.getByLabel("Priority fee (Gwei)").fill("31");
  await preview.click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(/priority/i);
  await expect(page.getByRole("button", { name: /Download/ })).toHaveCount(0);

  await page.getByLabel("Priority fee (Gwei)").fill("1.5");
  await preview.click();
  const expected = {
    type: "0x2",
    chainId: "0x1",
    nonce: "0x7",
    gas: "0x5208",
    maxFeePerGas: "0x6fc23ac00",
    maxPriorityFeePerGas: "0x59682f00",
    to: recipient,
    value: "0xde0b6b3a7640001",
    data: "0x",
    accessList: [],
  };
  const json = page.getByRole("dialog").locator("pre").filter({ hasText: "maxPriorityFeePerGas" });
  expect(JSON.parse(await json.innerText())).toEqual(expected);
  expect(JSON.parse(await downloadText(page, "JSON"))).toEqual(expected);
  // Type byte followed by the nine unsigned RLP fields, without yParity, r or s.
  expect(await downloadText(page, "HEX")).toBe(
    "0x02f001078459682f008506fc23ac0082520894" + recipient.slice(2) + "880de0b6b3a764000180c0",
  );
  await page.getByRole("button", { name: "Edit fees" }).click();
  await expect(page.getByRole("button", { name: /Download/ })).toHaveCount(0);
  await page.getByLabel("Nonce").fill("8");
  await page.getByLabel("Max fee (Gwei)").fill("31");
  await preview.click();
  await expect(page.getByText("0.000651 ETH", { exact: true })).toBeVisible();
  const updatedJson = await downloadText(page, "JSON");
  expect(JSON.parse(updatedJson)).toEqual({
    ...expected,
    nonce: "0x8",
    maxFeePerGas: "0x737be7600",
  });
  await page.getByRole("dialog").getByRole("button", { name: "HEX", exact: true }).click();
  const raw = await page.getByRole("dialog").locator("pre").innerText();
  expect(raw).toContain("0x02f00108");
  const updatedHex = await downloadText(page, "HEX");
  expect(updatedHex).toBe(raw);

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Inspect", exact: true }).click();
  await page.getByLabel("File A contents").fill(updatedJson);
  await page.getByRole("button", { name: "Compare a second file" }).click();
  await page.getByLabel("File B contents").fill(updatedHex);
  await page.getByRole("button", { name: "Compare files" }).click();
  const report = page.getByRole("region", { name: "File review" });
  await expect(report).toContainText("Both files encode the same unsigned transaction.");
  await expect(report).toContainText("Ethereum Mainnet · 1");
  await expect(report).toContainText("0.000651 ETH");
  await expect(report.getByRole("alert")).toHaveCount(0);
  await checkOffline(page, calls);
});

test("downloads a custom Sepolia draft on mobile with exact calldata and no RPC", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const calls = await openOffline(page, baseURL!);
  await page
    .getByRole("banner")
    .getByRole("button", { name: /Mainnet/ })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Ethereum Sepolia", exact: true }).click();
  await page.getByRole("button", { name: "Builder" }).click();
  await page.getByLabel("Destination address").fill(recipient);
  await page.getByLabel("Calldata").fill("0x0001ff");
  await prepareFile(page, "75000");
  await page.getByRole("button", { name: "Preview signing file" }).click();
  await expect(page.getByRole("button", { name: "Download JSON" })).toBeInViewport();
  const dialog = page.getByRole("dialog");
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(JSON.parse(await downloadText(page, "JSON"))).toMatchObject({
    chainId: "0xaa36a7",
    nonce: "0x7",
    gas: "0x124f8",
    to: recipient,
    value: "0x0",
    data: "0x0001ff",
  });
  await checkOffline(page, calls);
});

test("builds ERC-20 calldata without a lookup and clears the mainnet draft on return to Sepolia", async ({
  page,
  baseURL,
}) => {
  const calls = await openOffline(page, baseURL!);
  await page.getByRole("button", { name: "ERC-20" }).click();
  await expect(page.getByRole("button", { name: "Look up" })).toBeHidden();
  await page.getByLabel("Token contract").fill(token);
  await page.getByLabel("Token decimals").fill("6");
  await page.getByLabel("Recipient address").fill(recipient);
  await page.getByLabel("Amount").fill("1.25");
  await prepareFile(page, "80000");
  await page.getByRole("button", { name: "Preview signing file" }).click();
  expect(JSON.parse(await downloadText(page, "JSON"))).toMatchObject({
    chainId: "0x1",
    gas: "0x13880",
    to: token,
    value: "0x0",
    data: "0xa9059cbb" + recipient.slice(2).padStart(64, "0") + "1312d0".padStart(64, "0"),
  });

  await page.keyboard.press("Escape");
  const banner = page.getByRole("banner");
  await banner.getByRole("button", { name: /Mainnet/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ethereum Sepolia", exact: true }).click();
  await expect(banner.getByRole("button", { name: /^Connect/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Simulate" })).toBeVisible();
  await expect(page.getByLabel("Recipient address")).toHaveValue("");
  await expect(page.getByLabel("Amount")).toHaveValue("");
  await checkOffline(page, calls);
});
