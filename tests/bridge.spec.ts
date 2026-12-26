import { expect, test, type Page } from "@playwright/test";

const recipient = "0x1111111111111111111111111111111111111111";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const word = (n: number) => n.toString(16).padStart(64, "0");
const addressWord = recipient.slice(2).padStart(64, "0");

async function openBridge(page: Page, baseURL: string, source: string) {
  const requests: string[] = [];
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
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL).origin) {
      return route.continue();
    }
    requests.push(request.method());
    return route.abort();
  });
  await page.goto("/");
  if (source !== "Ethereum Sepolia") {
    await page.getByRole("banner").getByRole("button", { name: "Sepolia", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Network" })
      .getByRole("button", { name: source, exact: true })
      .click();
  }
  await button(page, "Bridge").click();
  return requests;
}

test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => Reflect.get(window, "walletCalls"))).toEqual([]);
});

for (const [source, destination] of [
  ["OP Mainnet", "Ethereum Mainnet"],
  ["Base Sepolia", "Ethereum Sepolia"],
  ["Hemi Sepolia", "Ethereum Sepolia"],
  ["Boba Network", "Ethereum Mainnet"],
  ["Boba Sepolia", "Ethereum Sepolia"],
]) {
  test(
    source + " prepares the paired L1 withdrawal and hands off the exact bridge call",
    async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      const requests = await openBridge(page, baseURL!, source);
      const route = page.getByRole("region", { name: "Withdrawal route" });
      await expect(route).toContainText(source);
      await expect(route).toContainText(destination);
      await expect(route).toContainText("Prove the withdrawal on L1");
      await page.getByLabel("L1 recipient").fill(recipient);
      await page.getByLabel("Withdrawal amount (ETH)").fill("0.000000000000000001");
      await page.getByLabel("Minimum L1 gas").fill("99999");
      await button(page, "Preview withdrawal").click();
      await expect(page.locator("form").getByRole("alert")).toContainText("Minimum L1 gas");
      await page.getByLabel("Minimum L1 gas").fill("240000");
      await button(page, "Preview withdrawal").click();
      const data = "0xe11013dd" + addressWord + word(240000) + word(96) + word(0);
      await expect(route.locator("pre")).toHaveText(data);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
      await button(page, "Open withdrawal in builder").click();
      await expect(page.getByLabel("Destination address")).toHaveValue(
        "0x4200000000000000000000000000000000000010",
      );
      await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0.000000000000000001");
      await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue(data);
      expect(requests).toEqual([]);
    },
  );
}

for (const approval of [true, false]) {
  test(
    "Ethereum USDT prepares a separate " + (approval ? "exact approval" : "adapter transfer"),
    async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      const requests = await openBridge(page, baseURL!, "Ethereum Mainnet");
      await button(page, "Direct USDT0").click();
      await page.getByLabel("USDT0 destination").selectOption("2818");
      await page.getByLabel("Destination recipient").fill(recipient);
      await page.getByLabel("Source fee refund address").fill(recipient);
      await page.getByLabel("Send amount (USDT)").fill("1.000001");
      await expect(page.getByLabel("Minimum received (USDT0)")).toHaveValue("1.000001");
      await page.getByLabel("Messaging fee (wei)").fill("1000000");
      await button(page, "Preview USDT transfer").click();
      await expect(page.getByText(/The Ethereum adapter locks USDT/)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await button(page, approval ? "Open exact approval in builder" : "Open transfer in builder").click();
      const adapter = "6c96de32cea08842dcc4058c14d3aaad7fa41dee";
      const token = "dac17f958d2ee523a2206206994597c13d831ec7";
      expect((await page.getByLabel("Destination address").inputValue()).toLowerCase()).toBe(
        "0x" + (approval ? token : adapter),
      );
      await expect(page.getByLabel("Value", { exact: true })).toHaveValue(approval ? "0" : "0.000000000001");
      const data = (await page.getByLabel("Calldata", { exact: true }).inputValue()).toLowerCase();
      if (approval) expect(data).toBe("0x095ea7b3" + adapter.padStart(64, "0") + word(1_000_001));
      else expect(data).toContain(word(30322) + addressWord + word(1_000_001) + word(1_000_001));
      expect(requests).toEqual([]);
    },
  );
}

test("the Hemi deposit uses the paired cbBTC contract and excludes the OFT", async ({ page, baseURL }) => {
  const requests = await openBridge(page, baseURL!, "Ethereum Mainnet");
  await page.getByLabel("Destination network").selectOption("hemi");
  await page.getByLabel("Bridge asset").selectOption("cbBTC");
  await page.getByLabel("L2 recipient").fill(recipient);
  await page.getByLabel("Deposit amount (cbBTC)").fill("0.00000001");
  await button(page, "Preview deposit").click();
  await button(page, "Open deposit in builder").click();
  expect((await page.getByLabel("Destination address").inputValue()).toLowerCase()).toBe(
    "0x5eaa10f99e7e6d177ef9f74e519e319aa49f191e",
  );
  const data = (await page.getByLabel("Calldata", { exact: true }).inputValue()).toLowerCase();
  expect(data).toContain("1596be338b999e2376675c908168a7548c8b0525" + addressWord + word(1));
  expect(requests).toEqual([]);
});

test("Arbitrum Inbox deposits exclude recipients and require a direct caller confirmation after each edit", async ({
  page,
  baseURL,
}) => {
  const requests = await openBridge(page, baseURL!, "Ethereum Sepolia");
  await page.getByLabel("L2 recipient").fill(recipient);
  await page.getByLabel("Destination network").selectOption("arbitrum");
  await expect(page.getByLabel("L2 recipient")).toHaveCount(0);
  await expect(page.getByLabel("Minimum L2 gas")).toHaveCount(0);
  const amount = page.getByLabel("Deposit amount (ETH)");
  await amount.fill("0.1");
  await button(page, "Preview deposit").click();
  const route = page.getByRole("region", { name: "Deposit route" });
  await expect(route).toContainText("Arbitrum Sepolia");
  await expect(route).toContainText("aliased L2 address");
  await expect(route.locator("pre")).toHaveText("0x439370b1");
  const open = button(page, "Open deposit in builder");
  await expect(open).toBeDisabled();
  await route.getByRole("checkbox").check();
  await expect(open).toBeEnabled();
  await amount.fill("0.2");
  await expect(open).toHaveCount(0);
  await button(page, "Preview deposit").click();
  await expect(open).toBeDisabled();
  await route.getByRole("checkbox").check();
  await open.click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    /0xaae29b0366299461418f5324a79afc425be5ae21/i,
  );
  await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0.2");
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue("0x439370b1");
  await button(page, "Review transaction").click();
  const review = page.getByRole("dialog");
  await expect(review).toContainText("aliased L2 address");
  await expect(review.getByRole("button", { name: /Safe|multisig/ })).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("Arbitrum One initiates a local ArbSys withdrawal with an explicit L1 recipient", async ({
  page,
  baseURL,
}) => {
  const requests = await openBridge(page, baseURL!, "Arbitrum One");
  await expect(page.getByLabel("Minimum L1 gas")).toHaveCount(0);
  const route = page.getByRole("region", { name: "Withdrawal route" });
  await expect(route).toContainText("Ethereum Mainnet");
  await expect(route).toContainText("L1 Outbox");
  await page.getByLabel("L1 recipient").fill(recipient);
  await page.getByLabel("Withdrawal amount (ETH)").fill("0.03");
  await button(page, "Preview withdrawal").click();
  await expect(route.locator("pre")).toHaveText("0x25e16063" + addressWord);
  await button(page, "Open withdrawal in builder").click();
  await expect(page.getByLabel("Destination address")).toHaveValue(
    "0x0000000000000000000000000000000000000064",
  );
  await expect(page.getByLabel("Calldata", { exact: true })).toHaveValue("0x25e16063" + addressWord);
  expect(requests).toEqual([]);
});
