import { test, expect, type Page } from "@playwright/test";
const recipient = "0x" + "11".repeat(20);
const refund = "0x" + "22".repeat(20);
const sourceOft = "0x14e4a1b13bf7f943c8ff7c51fb60fa964a298d92";
const sourceToken = "fd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9";
const peer = "1cb6de532588fca4a21b7209de7c456af8434a65";
const textWord = (s: string) => s.padStart(64, "0");
const num = (n: number) => textWord(n.toString(16));
const btn = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

for (const online of [false, true]) {
  test(
    "builds an Arbitrum to Ink USDT0 transfer " + (online ? "with an expiring mock quote" : "offline"),
    async ({ page, baseURL }) => {
      const methods: string[] = [];
      const responses = [
        "0xa4b1",
        "0x123",
        "0x" + textWord(peer),
        "0x" + textWord(sourceToken),
        "0x" + num(6),
        "0x" + [0, 10_000_000, 160, 1_250_000, 1_250_000, 0].map(num).join(""),
        "0x" + num(1_000_000) + num(0),
      ];
      await page.route("**/*", (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (req.method() === "GET" && url.origin === new URL(baseURL!).origin) return route.continue();
        if (online && url.origin === "https://arb1.arbitrum.io" && req.method() === "POST") {
          const { method, id } = req.postDataJSON();
          methods.push(method);
          return route.fulfill({ json: { jsonrpc: "2.0", id, result: responses.shift() } });
        }
        methods.push("unexpected");
        return route.abort();
      });
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto("/");
      await btn(page, "Sepolia").click();
      await btn(page, "Arbitrum One").click();
      if (online) {
        await btn(page, "Arbitrum One").click();
        await page.getByLabel(/Enable online tools/).check();
        await btn(page, "Go online on mainnet").click();
      }
      await btn(page, "Bridge").click();
      await btn(page, "Direct USDT0").click();
      await page.getByLabel("USDT0 destination").selectOption("57073");
      await page.getByLabel("Destination recipient").fill(recipient);
      await page.getByLabel("Source fee refund address").fill(refund);
      await page.getByLabel("Send amount (USDT0)").fill("1.25");
      const fee = page.getByLabel("Messaging fee (wei)");
      expect(methods).toEqual([]);
      if (online) {
        await expect(btn(page, "Get OFT quote")).toBeDisabled();
        await page.getByLabel(/Allow a read-only OFT/).check();
        await btn(page, "Get OFT quote").click();
        await expect(fee).toHaveValue("1000000");
        expect(methods).toEqual(["eth_chainId", "eth_blockNumber", ...Array(5).fill("eth_call")]);
      } else {
        await expect(btn(page, "Get OFT quote")).toHaveCount(0);
        await fee.fill("1000000");
      }
      await btn(page, "Preview USDT0 transfer").click();
      await expect(btn(page, "Open exact approval in builder")).toHaveCount(0);
      await expect(btn(page, "Open transfer in builder")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (online) {
        await page.clock.setFixedTime(new Date(Date.now() + 180000));
        await btn(page, "Open transfer in builder").click();
        await expect(page.getByText(/quote is over 90 seconds/)).toBeVisible();
        await expect(fee).toHaveValue("");
        return;
      }
      await page.getByLabel("Source fee refund address").fill(recipient);
      await expect(fee).toHaveValue("");
      await expect(btn(page, "Open transfer in builder")).toHaveCount(0);
      await page.getByLabel("Source fee refund address").fill(refund);
      await page.getByLabel("Minimum received (USDT0)").fill("1.25");
      await fee.fill("1000000");
      await btn(page, "Preview USDT0 transfer").click();
      await btn(page, "Open transfer in builder").click();
      expect((await page.getByLabel("Destination address").inputValue()).toLowerCase()).toBe(sourceOft);
      await expect(page.getByLabel("Value", { exact: true })).toHaveValue("0.000000000001");
      await btn(page, "Review transaction").click();
      const review = page.getByRole("dialog");
      await expect(review).toContainText("30339");
      await expect(review).toContainText(refund);
      expect(methods).toEqual([]);
    },
  );
}
