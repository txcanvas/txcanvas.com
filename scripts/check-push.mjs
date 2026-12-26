// Explicit live check for an isolated browser profile. Sends one generic
// test via the browser's real push service. Never supplies a transfer.
import { chromium, firefox } from "@playwright/test";
import process from "node:process";
import { setTimeout as wait } from "node:timers/promises";

const [origin, browser] = process.argv.slice(2);
if (
  (origin !== "https://txcanvas.com" && !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) ||
  !["chrome", "firefox"].includes(browser)
) {
  throw new Error("Pass a TxCanvas origin and chrome or firefox to send a live test notification.");
}

const ctx =
  browser === "chrome"
    ? await chromium.launchPersistentContext("", {
        channel: "chrome",
        headless: true,
        ignoreDefaultArgs: ["--disable-background-networking"],
      })
    : await firefox.launchPersistentContext("", {
        headless: true,
        firefoxUserPrefs: {
          "dom.push.enabled": true,
          "dom.push.connection.enabled": true,
          "dom.push.serverURL": "wss://push.services.mozilla.com/",
        },
      });
const log = (s) => process.stdout.write(browser + " · " + s + "\n");
let enrolled = false;
const history = origin + "/#bridge-history";
const key = "txcanvas.bridge-push.v1";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const cleanup = async () => {
  const page = await ctx.newPage();
  await page.goto(history, { waitUntil: "domcontentloaded" });
  const hasToken = await page.evaluate((key) => !!globalThis.localStorage.getItem(key), key);
  if (hasToken) {
    const cleared = await page.evaluate(async (key) => {
      const r = await globalThis.fetch("/api/bridge-watch", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + globalThis.localStorage.getItem(key) },
        body: JSON.stringify({ action: "dismiss-test" }),
      });
      if (!r.ok || (await r.json()).test) return false;
      globalThis.localStorage.removeItem(key);
      return true;
    }, key);
    if (!cleared) throw new Error("Could not clear the temporary test.");
  }
  await page.evaluate(async () => {
    const sw = await globalThis.navigator.serviceWorker.getRegistration();
    const subscription = await sw?.pushManager.getSubscription();
    await subscription?.unsubscribe();
    for (const item of (await sw?.getNotifications()) ?? []) item.close();
  });
  log("Temporary device test cleared.");
};
try {
  await ctx.grantPermissions(["notifications"], { origin });
  // Keep a blank tab alive so closing the site does not exit the browser.
  await ctx.newPage();
  const page = await ctx.newPage();
  await page.goto(history, { waitUntil: "domcontentloaded" });
  await page.getByRole("region", { name: "Device push test" }).getByRole("checkbox").check();
  const response = page.waitForResponse(
    (r) => r.url() === origin + "/api/bridge-watch" && r.request().postDataJSON()?.action === "test",
    { timeout: 105000 },
  );
  enrolled = true;
  await button(page, "Send test push").click();
  const res = await response;
  if (!res.ok()) throw new Error("Device enrollment failed (" + res.status() + ").");
  await page.close();
  if (ctx.pages().some((p) => p.url().startsWith(origin))) throw new Error("Site tab still open.");
  log("Subscription registered. Site tabs closed.");
  await wait(15000);
  const check = await ctx.newPage();
  await check.goto(history, { waitUntil: "domcontentloaded" });
  const panel = check.getByRole("region", { name: "Device push test" });
  await panel
    .getByText(
      /Browser displayed the notification|Notification opened|Push delivery unavailable|Device delivery unconfirmed/,
    )
    .first()
    .waitFor({ timeout: 100000 });
  const displayed = await panel.getByText(/Browser displayed the notification|Notification opened/).count();
  if (!displayed) throw new Error("No browser receipt. Check delivery settings or service availability.");
  const present = await check.evaluate(async () => {
    const registration = await globalThis.navigator.serviceWorker.ready;
    const notices = await registration.getNotifications();
    return notices.some((n) => n.title === "TxCanvas · Test notification");
  });
  log("Device display acknowledged. Browser notification still listed: " + present + ".");
} catch (error) {
  process.exitCode = 1;
  log(
    "Check failed. " +
      (error instanceof Error ? error.message.split("\n")[0].slice(0, 120) : "Browser unavailable."),
  );
} finally {
  try {
    if (enrolled) await cleanup();
  } finally {
    await ctx.close();
  }
}
