import { devices, expect, test, type Page } from "@playwright/test";

const link = "c7".repeat(16);
const hash = "0x" + "53".repeat(32);
const destinationHash = "0x" + "68".repeat(32);
const other = "0x" + "ac".repeat(32);
const transfer = { kind: "ETH", source: 10, destination: 8453, hash, addedAt: 1760000000000 };
const fragment = "#bridge-history/delivery/" + link;
const stored = "txcanvas.bridge-history.v1";
const credential = "txcanvas.bridge-push.v1";
const secret = "af".repeat(32);

async function device(page: Page, baseURL: string, mode = "ready") {
  const unexpected: string[] = [];
  const calls: string[] = [];
  const state = { offline: mode === "offline" };
  await page.addInitScript(
    ({ stored, credential, secret, transfer, other, mode }) => {
      if (mode !== "no device") localStorage.setItem(credential, secret);
      const items = [{ ...transfer, hash: other }];
      if (mode !== "removed")
        items.push({ ...transfer, destination: mode === "route" ? 42161 : transfer.destination });
      localStorage.setItem(stored, JSON.stringify(items));
      Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
      Object.defineProperty(window, "ethereum", {
        value: {
          request() {
            sessionStorage.setItem("wallet", "1");
            throw new Error("No wallet expected");
          },
        },
      });
    },
    { stored, credential, secret, transfer, other, mode },
  );
  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === new URL(baseURL).origin) {
      if (req.method() === "GET") return route.continue();
      if (
        req.url() === url.origin + "/api/bridge-watch" &&
        req.method() === "POST" &&
        req.headers().authorization === "Bearer " + secret &&
        req.postData() === '{"action":"list"}'
      ) {
        calls.push("list");
        if (state.offline) return route.abort();
        const expires = Date.now() + (mode === "expired" ? -1000 : 60000);
        const watch = {
          transfer: { ...transfer, destinationHash },
          state: "delivered",
          scan: false,
          expires,
          link,
          push: "opened",
          attempts: 1,
        };
        const test = { link, expires, push: "opened", shownAt: Date.now() - 10000, openedAt: Date.now() };
        if (mode === "test") return route.fulfill({ json: { watches: [], test } });
        if (mode === "duplicate")
          return route.fulfill({
            json: { watches: [watch, { ...watch, transfer: { ...watch.transfer, hash: other } }] },
          });
        return route.fulfill({ json: { watches: [watch] } });
      }
    }
    unexpected.push(url.origin + url.pathname);
    return route.abort();
  });
  return { unexpected, calls, state };
}

test.describe("Notification links", () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  for (const model of ["iPhone 13", "Pixel 5"]) {
    test(model + " opens the matching transfer after a cold launch", async ({ page, baseURL }) => {
      await page.addInitScript(
        (value) => Object.defineProperty(navigator, "userAgent", { value }),
        devices[model].userAgent,
      );
      const { unexpected, calls } = await device(page, baseURL!);
      await page.goto("/" + fragment);
      const panel = page.getByRole("dialog", { name: "Transfer details" });
      await expect(panel.getByText(hash)).toBeVisible();
      await expect(panel.getByText(destinationHash)).toBeVisible();
      await expect(panel).toContainText("OP Mainnet");
      await expect(panel).toContainText("Base");
      await expect(panel).not.toContainText(other);
      await expect(page).toHaveURL(new URL("/", baseURL).href);
      expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      await panel.getByRole("button", { name: "View in history" }).click();
      await expect(page.locator("#transfer-details")).toContainText(hash);
      await expect(page.locator("#transfer-details")).toContainText("Unchecked");
      await expect(page.getByRole("button", { name: "Sepolia", exact: true })).toBeVisible();
      expect(await page.evaluate((k) => localStorage.getItem(k), stored)).not.toContain(destinationHash);
      expect(await page.evaluate(() => sessionStorage.getItem("wallet"))).toBeNull();
      expect(calls.length).toBeGreaterThan(0);
      expect(unexpected).toEqual([]);
    });
  }

  test("a resumed app opens test details, preserves a draft and distinguishes other alerts", async ({
    page,
    baseURL,
  }) => {
    const { unexpected } = await device(page, baseURL!, "test");
    await page.goto("/");
    const draft = page.locator("input:not([type=checkbox]):not([type=hidden])").first();
    await draft.fill("0x1234");
    await page.evaluate((link) => {
      location.hash = "#bridge-history/test/" + link;
    }, link);
    const panel = page.getByRole("dialog", { name: "Device notification test" });
    await expect(panel).toContainText("Notification opened");
    await expect(panel).not.toContainText(hash);
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await expect(draft).toHaveValue("0x1234");
    await page.evaluate((fragment) => {
      location.hash = fragment;
    }, fragment);
    await expect(page.getByRole("dialog")).toContainText("no longer available");
    expect(unexpected).toEqual([]);
  });

  for (const mode of ["expired", "removed", "route", "no device", "duplicate"]) {
    test("never substitutes an unrelated transfer · " + mode, async ({ page, baseURL }) => {
      const { unexpected, calls } = await device(page, baseURL!, mode);
      await page.goto("/" + fragment);
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(mode === "duplicate" ? "Could not refresh" : "no longer available");
      await expect(dialog).not.toContainText(hash);
      await expect(dialog).not.toContainText(other);
      await expect(dialog.getByRole("link")).toHaveCount(0);
      if (mode === "no device") expect(calls).toEqual([]);
      expect(unexpected).toEqual([]);
    });
  }
  test("a failed lookup can be retried from the same notice", async ({ page, baseURL }) => {
    const { unexpected, state } = await device(page, baseURL!, "offline");
    await page.goto("/" + fragment);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Could not refresh");
    state.offline = false;
    await dialog.getByRole("button", { name: "Refresh notification" }).click();
    await expect(dialog).toContainText(destinationHash);
    expect(unexpected).toEqual([]);
  });
});
