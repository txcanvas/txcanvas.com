import { expect, test, type Page } from "@playwright/test";

const signature = "0x" + "01".padStart(64, "0").repeat(2) + "1b";
const textSigner = "0x08bF65667B7251147558018D559Fe1bf5C095F58";
const typedSigner = "0xA1858726f568dF99A9B9a2F875590ef9D412af37";
type Call = { method: string; params: string[] };
type Behavior = "normal" | "decline" | "switch" | "delay";

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function mock(page: Page, baseURL: string, signer: string, behavior: Behavior = "normal") {
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.method() === "GET" && new URL(request.url()).origin === new URL(baseURL).origin) {
      return route.continue();
    }
    throw new Error("Message review must not contact an RPC.");
  });
  await page.addInitScript(
    ({ signer, signature, behavior }) => {
      const calls: Call[] = [];
      let chain = "0xaa36a7";
      Object.assign(window, {
        calls,
        ethereum: {
          on() {},
          removeListener() {},
          async request({ method, params }: Call) {
            calls.push({ method, params });
            if (method === "eth_chainId") return chain;
            if (method === "eth_accounts" || method === "eth_requestAccounts") return [signer];
            if (method === "wallet_requestPermissions") {
              return [{ parentCapability: "eth_accounts", caveats: [{ value: [signer] }] }];
            }
            if (method === "personal_sign" || method === "eth_signTypedData_v4") {
              if (behavior === "decline") throw Object.assign(new Error("denied"), { code: 4001 });
              if (behavior === "switch") chain = "0x1";
              if (behavior === "delay")
                await new Promise<void>((resolve) => Object.assign(window, { releaseMessage: resolve }));
              return signature;
            }
            throw new Error("Unexpected wallet method");
          },
        },
      });
    },
    { signer, signature, behavior },
  );
  await page.goto("/");
  await button(page, "Messages").click();
  return () => page.evaluate(() => (window as typeof window & { calls: Call[] }).calls);
}

async function prepare(page: Page, typed = false) {
  await button(page, "Connect wallet").click();
  await button(page, "Browser wallet").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  if (typed) await button(page, "Typed · EIP-712").click();
  await button(page, "Use example").click();
  await button(page, "Review message").click();
  const sign = button(page, "Sign message in wallet");
  await expect(sign).toBeDisabled();
  await page.getByRole("checkbox", { name: /I verified the signer/ }).check();
  await expect(sign).toBeDisabled();
  await page.getByRole("checkbox", { name: /I understand the authorization/ }).check();
  return sign;
}

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([]);
});

for (const typed of [false, true]) {
  test(
    "reviews and verifies a mocked " + (typed ? "EIP-712" : "EIP-191") + " wallet result",
    async ({ page, baseURL }) => {
      const signer = typed ? typedSigner : textSigner;
      const calls = await mock(page, baseURL!, signer);
      const sign = await prepare(page, typed);
      const preview = page.getByRole("region", { name: "Message review" });
      await expect(preview).toContainText(signer);
      const method = typed ? "eth_signTypedData_v4" : "personal_sign";
      expect((await calls()).some((call) => call.method === method)).toBe(false);
      const payload = typed
        ? await preview.locator("pre").last().innerText()
        : "0x547843616e766173206578616d706c65";
      if (typed) expect(JSON.parse(payload).message.id).toBe("9007199254740993");
      await sign.click();
      await expect(preview).toContainText("Signature verified for the expected signer.");
      const requests = await calls();
      expect(requests.slice(-5).map((call) => call.method)).toEqual([
        "eth_chainId",
        "eth_accounts",
        method,
        "eth_chainId",
        "eth_accounts",
      ]);
      expect(requests.filter((call) => call.method === method)).toEqual([
        { method, params: typed ? [signer, payload] : [payload, signer] },
      ]);
      expect(requests.some(({ method }) => method === "eth_sign" || method.startsWith("eth_send"))).toBe(
        false,
      );
      await button(page, "History").click();
      await expect(page.getByRole("dialog")).toContainText("No activity yet");
      await page.keyboard.press("Escape");
      await page.getByLabel("Expected signer").fill("");
      await expect(button(page, "Copy signature")).toHaveCount(0);
    },
  );
}

test("verifies an EOA signature offline on mainnet and rejects the wrong EIP-712 domain", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const calls = await mock(page, baseURL!, textSigner);
  await button(page, "Sepolia").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Ethereum Mainnet/ })
    .click();
  await button(page, "Use example").click();
  await page.getByLabel("Expected signer").fill(textSigner);
  await button(page, "Review message").click();
  await page.getByLabel("Existing signature").fill(signature);
  await button(page, "Verify locally").click();
  await expect(page.getByText("Signature matches the expected signer.")).toBeVisible();
  await expect(button(page, "Sign message in wallet")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await button(page, "Typed · EIP-712").click();
  await button(page, "Use example").click();
  const input = page.getByLabel("Typed data (JSON)");
  const value = JSON.parse(await input.inputValue());
  value.domain.chainId = 11155111;
  await input.fill(JSON.stringify(value));
  await button(page, "Review message").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("selected network");
  expect(await calls()).toEqual([]);
});

for (const action of ["decline", "switch"] as const) {
  test(
    "rejects the wallet result on " + action + " without retry or fallback",
    async ({ page, baseURL }) => {
      const calls = await mock(page, baseURL!, textSigner, action);
      const sign = await prepare(page);
      await sign.click();
      const error = page.getByRole("region", { name: "Message review" }).getByRole("alert");
      await expect(error).toContainText(action === "decline" ? "Signature declined" : "network changed");
      await expect(sign).toBeDisabled();
      await expect(button(page, "Copy signature")).toHaveCount(0);
      expect(
        (await calls()).filter(({ method }) => /sign|send/i.test(method)).map(({ method }) => method),
      ).toEqual(["personal_sign"]);
    },
  );
}

test("editing the message discards a late wallet result and resets consent", async ({
  page,
  baseURL,
}) => {
  await mock(page, baseURL!, textSigner, "delay");
  await (await prepare(page)).click();
  await expect(button(page, "Stop waiting")).toBeVisible();
  await page.getByLabel("Message text").fill("Edited text");
  await page.evaluate(() => (window as typeof window & { releaseMessage: () => void }).releaseMessage());
  await button(page, "Review message").click();
  await expect(button(page, "Sign message in wallet")).toBeDisabled();
  await expect(button(page, "Copy signature")).toHaveCount(0);
});
