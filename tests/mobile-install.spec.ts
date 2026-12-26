import { devices, expect, test } from "@playwright/test";

test("install metadata supplies standalone launch and square app icons", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute("content", "yes");
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "TxCanvas");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/apple-touch-icon.png");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ id: "/", start_url: "/", scope: "/", display: "standalone" });
  expect(manifest.shortcuts).toContainEqual({ name: "Bridge history", url: "/#bridge-history" });
  for (const [path, pixels, purpose] of [
    ["/icon-192.png", 192, undefined],
    ["/icon-512.png", 512, undefined],
    ["/icon-maskable.png", 512, "maskable"],
    ["/apple-touch-icon.png", 180, undefined],
  ] as const) {
    if (pixels !== 180) {
      expect(manifest.icons).toContainEqual({
        src: path,
        type: "image/png",
        sizes: pixels + "x" + pixels,
        ...(purpose && { purpose }),
      });
    }
    const response = await request.get(path);
    expect(response.headers()["content-type"]).toContain("image/png");
    const png = await response.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([pixels, pixels]);
  }
});

// These tests exercise the UI only. A real mobile receipt requires the
// installed app on iOS or a supported Android browser and an actual tap.
test.describe("mobile Web Push setup", () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  for (const mode of [
    "iPhone tab",
    "iPad desktop tab",
    "iPhone app",
    "Android tab",
    "Android app",
    "Android denied",
    "Android unsupported",
  ]) {
    test(mode + " shows only actionable consent controls", async ({ page, baseURL }) => {
      const userAgent = mode.startsWith("iPad")
        ? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15"
        : devices[mode.startsWith("Android") ? "Pixel 5" : "iPhone 13"].userAgent;
      const unexpected: string[] = [];
      await page.route("**/*", (route) => {
        const req = route.request();
        if (req.method() === "GET" && new URL(req.url()).origin === new URL(baseURL!).origin)
          return route.continue();
        unexpected.push(req.url());
        return route.abort();
      });
      await page.addInitScript(
        ({ mode, userAgent }) => {
          Object.defineProperties(navigator, {
            userAgent: { value: userAgent },
            maxTouchPoints: { value: 5 },
            standalone: { value: mode === "iPhone app" },
          });
          if (mode === "Android app") {
            const match = window.matchMedia.bind(window);
            window.matchMedia = (query) => match(query === "(display-mode: standalone)" ? "all" : query);
          }
          if (mode === "Android unsupported") Object.defineProperty(window, "PushManager", { value: undefined });
          Object.defineProperty(window, "Notification", {
            value: {
              permission: mode === "Android denied" ? "denied" : "default",
              requestPermission: () => sessionStorage.setItem("requested", "yes"),
            },
          });
        },
        { mode, userAgent },
      );
      await page.goto("/#bridge-history");
      const panel = page.getByRole("region", { name: "Device push test" });
      await expect(panel).toHaveAttribute("id", "push-test");
      await expect(panel).toHaveAttribute("tabindex", "-1");
      const consent = panel.getByRole("checkbox");
      const send = panel.getByRole("button", { name: "Send test push" });
      if (mode === "Android tab" || mode.endsWith(" app")) {
        await expect(panel).toContainText(mode === "Android tab" ? "Chrome menu" : "Keep TxCanvas installed");
        await expect(send).toBeDisabled();
        await consent.check();
        await expect(send).toBeEnabled();
      } else {
        const reason =
          mode === "Android denied"
            ? "Notifications are blocked"
            : mode === "Android unsupported"
              ? "Web Push is unavailable"
              : "Open as Web App";
        await expect(panel).toContainText(reason);
        await expect(consent).toHaveCount(0);
        await expect(send).toHaveCount(0);
      }
      expect(await page.evaluate(() => sessionStorage.getItem("requested"))).toBeNull();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(unexpected).toEqual([]);
    });
  }
});
